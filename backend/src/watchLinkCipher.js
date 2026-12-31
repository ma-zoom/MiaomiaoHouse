import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { hashToken } from "./sessionService.js";

const defaultFile = join(homedir(), ".miaomiaohouse", "watch-link.key");
const version = 1;
// v1 二进制布局依次为版本号、随机向量、认证标签和 43 字节的手表凭证密文。
const ivSize = 12;
const tagOffset = 1 + ivSize;
const bodyOffset = tagOffset + 16;
const encodedSize = bodyOffset + 43;

// 单机首次写入时在项目和数据库之外创建密钥。只读操作不创建或覆盖密钥。
function fileKey(path, create) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (!create || error.code !== "ENOENT") throw error;
  }
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const key = randomBytes(32);
  try {
    writeFileSync(path, key, { flag: "wx", mode: 0o600 });
    return key;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    return readFileSync(path);
  }
}

// 降为只读不改变凭证。其余不可变的授权信息必须与密文匹配。
function context(link) {
  return Buffer.from([version, link.userId, link.workspaceId, link.expiresAt, link.hash].join(":"));
}

export function createWatchLinkCipher({ keyFile, secret = process.env.WATCH_LINK_ENCRYPTION_KEY } = {}) {
  let key;
  function getKey(create) {
    if (key) return key;
    let bytes;
    if (secret) {
      if (!/^[a-zA-Z0-9+/_-]{43}=?$/.test(secret)) throw new Error("手表链接密钥格式错误");
      bytes = Buffer.from(secret, "base64url");
    } else if (process.env.NODE_ENV === "test" && !keyFile) {
      bytes = randomBytes(32);
    } else {
      bytes = fileKey(keyFile || defaultFile, create);
    }
    if (bytes.length !== 32) throw new Error("手表链接密钥长度错误");
    key = bytes;
    return key;
  }

  function seal(link, token) {
    const iv = randomBytes(ivSize);
    const cipher = createCipheriv("aes-256-gcm", getKey(true), iv);
    cipher.setAAD(context(link));
    const body = Buffer.concat([cipher.update(token, "ascii"), cipher.final()]);
    return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), body]);
  }

  function open(link) {
    const data = link.ciphertext;
    if (!Buffer.isBuffer(data) || data[0] !== version || data.length !== encodedSize) throw new Error("手表链接格式错误");
    const cipher = createDecipheriv("aes-256-gcm", getKey(false), data.subarray(1, tagOffset));
    cipher.setAAD(context(link));
    cipher.setAuthTag(data.subarray(tagOffset, bodyOffset));
    const token = Buffer.concat([cipher.update(data.subarray(bodyOffset)), cipher.final()]).toString("ascii");
    if (hashToken(token) !== link.hash) throw new Error("手表链接校验失败");
    return token;
  }

  return { seal, open };
}
