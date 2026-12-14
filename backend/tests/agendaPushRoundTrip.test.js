import { createECDH, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import ece from "http_ece";
import webpush from "web-push";
import { MemoryAgendaStore } from "../src/agendaStore.js";
import { MemoryNotificationStore } from "../src/notificationStore.js";
import { createAgendaInbox } from "../src/agendaInbox.js";
import { dispatchAgendaReminders } from "../src/agendaReminders.js";
import { mutateAgenda } from "../src/agendaService.js";
import { createWebPushService } from "../src/webPushService.js";
import { agendaNoticeId } from "../../frontend/src/utils/agendaNotificationLink.js";
import { board, make, now } from "./agendaActionScenarios.js";
import { monday, viewer } from "./agendaSample.js";

// 真实库只生成请求，在本机解密。替换发送器，不连接设备或推送服务。
async function offlinePush(payload) {
  const recipient = createECDH("prime256v1");
  recipient.generateKeys();
  const auth = randomBytes(16).toString("base64url");
  const subscription = {
    endpoint: "https://web.push.apple.com/offline-test",
    keys: { p256dh: recipient.getPublicKey("base64url"), auth },
  };
  const keys = webpush.generateVAPIDKeys();
  const service = createWebPushService({
    env: {
      WEB_PUSH_ENABLED: "true",
      WEB_PUSH_CONTACT: "https://ma.example.com",
      WEB_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
      WEB_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
    },
    loadLibrary: async () => ({
      sendNotification: (sub, body, options) => webpush.generateRequestDetails(sub, body, options),
    }),
  });
  const request = await service.send(subscription, payload);
  expect(request.headers["Content-Encoding"]).toBe("aes128gcm");
  expect(request.body.includes(Buffer.from(payload.title))).toBe(false);
  const plaintext = ece.decrypt(request.body, {
    version: "aes128gcm",
    privateKey: recipient,
    authSecret: auth,
  });
  return JSON.parse(plaintext.toString("utf8"));
}

async function clickNotification(payload) {
  const handlers = {};
  const origin = "https://ma.example.com";
  const showNotification = vi.fn(),
    openWindow = vi.fn();
  const self = {
    location: { origin },
    addEventListener: (type, fn) => {
      handlers[type] = fn;
    },
    registration: { showNotification },
    clients: { matchAll: async () => [], openWindow },
  };
  runInNewContext(readFileSync(new URL("../../frontend/public/sw.js", import.meta.url), "utf8"), {
    self,
    URL,
  });
  let pending;
  const waitUntil = (promise) => {
    pending = promise;
  };
  handlers.push({ data: { json: () => payload }, waitUntil });
  await pending;
  expect(showNotification).toHaveBeenCalledOnce();
  const [title, options] = showNotification.mock.calls[0];
  expect(title).toBe(payload.title);
  expect(options).toMatchObject({ body: payload.body, tag: payload.tag });
  const close = vi.fn();
  handlers.notificationclick({ notification: { ...options, close }, waitUntil });
  await pending;
  expect(close).toHaveBeenCalledOnce();
  expect(openWindow).toHaveBeenCalledOnce();
  const url = new URL(openWindow.mock.calls[0][0]);
  expect(url.origin).toBe(origin);
  expect(url.pathname).toBe("/personal-todo");
  return agendaNoticeId(url.pathname.slice(1), Object.fromEntries(url.searchParams));
}

it("共同事项仅入队一次，离线加密和点击后定位同一事项，成员撤权后旧通知失效", async () => {
  const store = new MemoryAgendaStore();
  const enqueue = vi.fn();
  let allowed = true;
  const services = {
    store,
    notificationStore: new MemoryNotificationStore(),
    todoStore: { getWorkspaceMembers: async () => [{ userId: 1 }, { userId: 2 }] },
    viewerFor: async (id) => (allowed || Number(id) === 1 ? viewer(Number(id)) : null),
    pushStore: { ensureSchema: async () => {}, enqueue },
  };
  const inbox = createAgendaInbox(services);
  const due = monday + " 08:15:03.123";
  const fields = { title: "整理会议资料", date: monday, reminder: { type: "absolute", at: due } };
  await mutateAgenda(store, viewer(), make(fields, board), now);
  await mutateAgenda(store, viewer(), make({ ...fields, title: "私人事项" }), now);
  expect(await dispatchAgendaReminders(services, due)).toHaveLength(3);
  expect(await dispatchAgendaReminders(services, due)).toEqual([]);
  expect(enqueue).toHaveBeenCalledTimes(2);
  const [notice, target] = enqueue.mock.calls.find(([, , user]) => user === 2);
  const row = store.deliveries.get(String(notice.id));
  expect(row).toMatchObject({ user_id: "2", workspace_id: target.workspace_id });
  const payload = await inbox.push(row);
  expect(payload.tag).toBe("ma-notification-" + notice.id);
  expect(payload.title).toContain(fields.title);
  expect(payload.body).toContain("08:15");
  const link = new URL(payload.url, "https://ma.example.com");
  expect(link.searchParams.get("workspaceId")).toBe(board.expectedWorkspaceId);
  expect(link.searchParams.get("date")).toBe(monday);
  const id = await clickNotification(await offlinePush(payload));
  expect(id).toBe(String(notice.id));
  const member = viewer(2);
  const { entry } = await inbox.detail(member, id);
  expect(entry).toMatchObject({
    title: fields.title,
    occurrenceKey: row.occurrence_key,
    workspaceId: board.expectedWorkspaceId,
  });
  allowed = false;
  expect(await inbox.push(row)).toBeNull();
  await expect(inbox.detail(member, id)).rejects.toMatchObject({ status: 404 });
});
