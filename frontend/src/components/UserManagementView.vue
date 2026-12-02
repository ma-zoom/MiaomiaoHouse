<script setup>
import { computed, onMounted, ref } from "vue";
import { Ban, RefreshCw, Save, UserPlus } from "@lucide/vue";
import { createUser, disableUser, listUsers, updateUser } from "../api/client.js";
import { useAppToastSource } from "../utils/appToast.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  }
});

const users = ref([]);
const isLoading = ref(false);
const isSaving = ref(false);
const errorMessage = ref("");
const successMessage = ref("");
useAppToastSource(errorMessage, { type: "error", key: "legacy-user-management-error" });
useAppToastSource(successMessage, { type: "success", key: "legacy-user-management-success" });
const editingUsers = ref({});
const newUser = ref(createEmptyUser());

const activeUsers = computed(() => users.value.filter((user) => user.status === "active").length);

function createEmptyUser() {
  return {
    username: "",
    displayName: "",
    password: "",
    role: "user",
    status: "active"
  };
}

function toEditForm(user) {
  return {
    displayName: user.displayName || user.username,
    role: user.role,
    status: user.status,
    password: ""
  };
}

function resetMessages() {
  errorMessage.value = "";
  successMessage.value = "";
}

async function loadUsers() {
  isLoading.value = true;
  resetMessages();

  try {
    const result = await listUsers(props.sessionToken);
    users.value = Array.isArray(result.items) ? result.items : [];
    editingUsers.value = Object.fromEntries(users.value.map((user) => [user.id, toEditForm(user)]));
  } catch (error) {
    errorMessage.value = error.message || "用户列表加载失败。";
  } finally {
    isLoading.value = false;
  }
}

async function handleCreateUser() {
  isSaving.value = true;
  resetMessages();

  try {
    const result = await createUser(props.sessionToken, newUser.value);
    users.value.push(result.item);
    editingUsers.value[result.item.id] = toEditForm(result.item);
    newUser.value = createEmptyUser();
    successMessage.value = "用户已创建。";
  } catch (error) {
    errorMessage.value = error.message || "用户创建失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleSaveUser(user) {
  isSaving.value = true;
  resetMessages();

  try {
    const form = editingUsers.value[user.id];
    const payload = {
      displayName: form.displayName,
      role: form.role,
      status: form.status
    };

    if (form.password) {
      payload.password = form.password;
    }

    const result = await updateUser(props.sessionToken, user.id, payload);
    const index = users.value.findIndex((item) => item.id === user.id);
    if (index >= 0) {
      users.value.splice(index, 1, result.item);
    }
    editingUsers.value[result.item.id] = toEditForm(result.item);
    successMessage.value = "用户信息已更新。";
  } catch (error) {
    errorMessage.value = error.message || "用户更新失败。";
  } finally {
    isSaving.value = false;
  }
}

async function handleDisableUser(user) {
  if (user.username === "MAMA") {
    return;
  }

  isSaving.value = true;
  resetMessages();

  try {
    const result = await disableUser(props.sessionToken, user.id);
    const index = users.value.findIndex((item) => item.id === user.id);
    if (index >= 0) {
      users.value.splice(index, 1, result.item);
    }
    editingUsers.value[result.item.id] = toEditForm(result.item);
    successMessage.value = "用户已停用。";
  } catch (error) {
    errorMessage.value = error.message || "用户停用失败。";
  } finally {
    isSaving.value = false;
  }
}

onMounted(() => {
  void loadUsers();
});
</script>

<template>
  <section class="h-full overflow-y-auto bg-slate-50/70 p-4 lg:p-6">
    <div class="mx-auto flex max-w-6xl flex-col gap-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 class="text-2xl font-bold text-slate-900">用户管理</h2>
          <p class="mt-1 text-sm text-slate-500">当前 {{ users.length }} 个用户，{{ activeUsers }} 个启用。</p>
        </div>
        <button class="btn btn-sm bg-white text-slate-700 shadow-sm" type="button" :disabled="isLoading" @click="loadUsers">
          <RefreshCw :size="16" :class="{ 'animate-spin': isLoading }" />
          刷新
        </button>
      </div>

      <form class="grid gap-3 rounded border border-slate-200 bg-white p-4 shadow-sm lg:grid-cols-[1fr_1fr_1fr_150px_130px]" @submit.prevent="handleCreateUser">
        <input v-model.trim="newUser.username" class="input input-bordered input-sm" autocomplete="off" placeholder="账号" type="text" />
        <input v-model.trim="newUser.displayName" class="input input-bordered input-sm" autocomplete="off" placeholder="显示名" type="text" />
        <input v-model="newUser.password" class="input input-bordered input-sm" autocomplete="new-password" placeholder="初始密码" type="password" />
        <select v-model="newUser.role" class="select select-bordered select-sm">
          <option value="user">普通用户</option>
          <option value="super_admin">超级管理员</option>
        </select>
        <button class="btn btn-sm btn-primary" type="submit" :disabled="isSaving">
          <UserPlus :size="16" />
          新增
        </button>
      </form>

      <div class="overflow-x-auto rounded border border-slate-200 bg-white shadow-sm">
        <div class="min-w-[920px]">
        <div class="grid grid-cols-[1fr_1fr_140px_120px_1.2fr_170px] gap-3 border-b border-slate-100 bg-slate-100/70 px-4 py-3 text-xs font-semibold text-slate-500">
          <span>账号</span>
          <span>显示名</span>
          <span>身份</span>
          <span>状态</span>
          <span>重置密码</span>
          <span>操作</span>
        </div>

        <div v-if="isLoading" class="flex items-center justify-center py-10">
          <span class="loading loading-spinner text-primary"></span>
        </div>

        <div v-else-if="users.length === 0" class="px-4 py-10 text-center text-sm text-slate-500">
          暂无用户。
        </div>

        <template v-else>
          <div
            v-for="user in users"
            :key="user.id"
            class="grid grid-cols-[1fr_1fr_140px_120px_1.2fr_170px] items-center gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-b-0"
          >
            <div>
              <p class="font-semibold text-slate-800">{{ user.username }}</p>
              <p class="text-xs text-slate-400">{{ user.authType === 'dynamic' ? '动态令牌' : '账号密码' }}</p>
            </div>
            <input v-model.trim="editingUsers[user.id].displayName" class="input input-bordered input-sm" type="text" />
            <select v-model="editingUsers[user.id].role" class="select select-bordered select-sm" :disabled="user.username === 'MAMA'">
              <option value="user">普通用户</option>
              <option value="super_admin">超级管理员</option>
            </select>
            <select v-model="editingUsers[user.id].status" class="select select-bordered select-sm" :disabled="user.username === 'MAMA'">
              <option value="active">启用</option>
              <option value="disabled">停用</option>
            </select>
            <input v-model="editingUsers[user.id].password" class="input input-bordered input-sm" autocomplete="new-password" placeholder="留空则不修改" type="password" />
            <div class="flex gap-2">
              <button class="btn btn-sm bg-slate-900 text-white" type="button" :disabled="isSaving" @click="handleSaveUser(user)">
                <Save :size="15" />
                保存
              </button>
              <button class="btn btn-sm border-red-200 bg-red-50 text-red-700" type="button" :disabled="isSaving || user.username === 'MAMA'" @click="handleDisableUser(user)">
                <Ban :size="15" />
                停用
              </button>
            </div>
          </div>
        </template>
        </div>
      </div>
    </div>
  </section>
</template>
