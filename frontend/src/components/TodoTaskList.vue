<script setup>
import { Check, Circle, Pencil, Plus, Repeat, Move, Trash2, Bell, Loader2 } from "@lucide/vue";
import { computed, inject } from "vue";
import { TODO_SWIPE, useTodoSwipe } from "../utils/useTodoSwipe.js";

const props = defineProps({
  items: { type: Array, required: true },
  title: { type: String, default: "待办清单" },
  allowClassify: { type: Boolean, default: false },
  creating: { type: Boolean, default: false },
  mobile: { type: Boolean, default: false },
  continuous: { type: Boolean, default: false },
  currentLabel: { type: String, default: "今天" },
  isMutating: { type: Function, required: true },
  reminderLabel: { type: Function, required: true },
  attribution: { type: Function, required: true },
  carryoverDays: { type: Function, required: true }
});
defineEmits(["create", "complete", "edit", "delete", "classify", "postpone"]);
const { activeSwipeTodoId, swipeOffsetMap, isTouchSwiping, onTodoTouchStart, onTodoTouchMove,
  onTodoTouchEnd, onTodoTouchCancel, handleSwipeClick, closeSwipeAction } = inject(TODO_SWIPE, null)
  || useTodoSwipe({ isDisabled: id => props.isMutating(id) });
const bottomComposer = computed(() => props.continuous && props.mobile);
const groups = computed(() => {
  if (!props.continuous) return [{ key: "all", items: props.items }];
  const carried = [], current = [], completed = [];
  for (const todo of props.items) {
    if (todo.completed) completed.push(todo);
    else if (props.carryoverDays(todo) > 0) carried.push(todo);
    else current.push(todo);
  }
  return [
    { key: "carried", label: "顺延待办", items: carried },
    { key: "current", label: props.currentLabel, items: current },
    { key: "completed", label: "已完成", items: completed }
  ].filter(group => group.key === "current" || group.items.length);
});
</script>

<template>
  <section class="todo-task-list" :class="{ 'is-creating': creating, 'is-unclassified': allowClassify, 'is-empty': !items.length, 'is-continuous': continuous, 'has-bottom-composer': bottomComposer }" :aria-label="title">
    <header v-if="!bottomComposer" class="task-list-heading">
      <slot name="heading">
        <h3>{{ title }} <span>{{ items.length }}</span></h3>
        <button v-if="!allowClassify" type="button" class="task-list-add" aria-label="新建待办" @click="$emit('create')"><span><Plus :size="15" aria-hidden="true" />新增</span></button>
        <span v-else class="task-list-hint">{{ items.length ? '可分配到任意象限' : '暂无待分类事项' }}</span>
      </slot>
    </header>
    <div class="task-list-scroll" data-todo-scroll>
      <slot v-if="!bottomComposer" name="create-row" />
      <div v-if="!continuous && !items.length && !creating" class="task-list-empty">
        <slot name="empty">
          <span class="task-empty-icon" aria-hidden="true"><Check :size="24" /></span>
          <p>{{ allowClassify ? '暂无待分类事项' : '当天暂无待办' }}</p>
          <span>{{ allowClassify ? '新事项可以在这里安排分类' : '点击新增，记下第一件事' }}</span>
        </slot>
      </div>
      <template v-for="group in groups" :key="group.key">
      <header v-if="continuous" class="task-group-heading" :data-task-group="group.key">
        <h3>{{ group.label }}<span>{{ group.items.length }}</span></h3>
      </header>
      <p v-if="continuous && !group.items.length" class="task-group-empty">{{ items.length ? '暂无新增待办' : '记下一件事，开始今天的安排' }}</p>
      <article v-for="todo in group.items" :key="todo.id" :data-todo-id="todo.id" class="task-list-row" :class="{ 'is-mobile-row': mobile, 'is-done': todo.completed }">
        <button v-if="mobile" type="button" class="task-swipe-delete" :disabled="isMutating(todo.id) || activeSwipeTodoId !== todo.id || isTouchSwiping"
          :style="{ visibility: (swipeOffsetMap[todo.id] || 0) < 0 ? 'visible' : 'hidden' }"
          :aria-hidden="activeSwipeTodoId !== todo.id || isTouchSwiping" :tabindex="activeSwipeTodoId === todo.id && !isTouchSwiping ? 0 : -1"
          aria-label="删除待办" @click="closeSwipeAction(todo.id); $emit('delete', todo)"><Trash2 :size="18" /><span>删除</span></button>
        <div class="task-list-row-content" :class="{ 'is-swiping': mobile && isTouchSwiping && activeSwipeTodoId === todo.id }"
          :style="mobile ? { transform: `translate3d(${swipeOffsetMap[todo.id] || 0}px, 0, 0)` } : undefined"
          @pointerdown="mobile && onTodoTouchStart($event, todo, false)" @pointermove="mobile && onTodoTouchMove($event, todo)"
          @pointerup="mobile && onTodoTouchEnd($event, todo)" @pointercancel="mobile && onTodoTouchCancel()"
          @lostpointercapture.self="mobile && onTodoTouchCancel()" @click.capture="mobile && handleSwipeClick($event, todo)"
          @keydown.esc="closeSwipeAction(todo.id)">
        <button type="button" class="task-check" :aria-label="todo.completed ? '恢复为未完成' : '标记完成'" :aria-pressed="!!todo.completed" :disabled="isMutating(todo.id)" @click="$emit('complete', todo)">
          <Loader2 v-if="isMutating(todo.id)" :size="20" class="animate-spin" />
          <Check v-else-if="todo.completed" :size="20" /><Circle v-else :size="20" />
        </button>
        <div class="task-list-copy">
          <button type="button" class="task-list-content" :aria-label="todo.content" :disabled="isMutating(todo.id)" @click="$emit('edit', todo)">
            <span class="task-list-title" :class="{ 'is-completed': todo.completed }">{{ todo.content }}</span>
            <span v-if="todo.remind_at || carryoverDays(todo) > 0 || attribution(todo)" class="task-list-metadata">
              <span v-if="todo.remind_at" class="task-reminder" :class="{ 'is-sent': todo.reminder_state === 'sent' }"><Bell :size="12" aria-hidden="true" />{{ reminderLabel(todo.remind_at, todo.todo_date) }}{{ todo.reminder_state === 'sent' ? ' · 已提醒' : '' }}</span>
              <span v-if="carryoverDays(todo) > 0" class="task-carryover">顺延 {{ carryoverDays(todo) }} 天</span>
              <span v-if="attribution(todo)" class="task-attribution" :title="attribution(todo)">{{ attribution(todo) }}</span>
            </span>
          </button>
        </div>
        <div class="task-list-actions">
          <button type="button" aria-label="编辑待办" :disabled="isMutating(todo.id)" @click="$emit('edit', todo)"><Pencil :size="16" /></button>
          <button v-if="allowClassify" type="button" class="task-classify" aria-label="分配象限" :disabled="isMutating(todo.id)" @click="$emit('classify', todo)">
            <Move :size="16" aria-hidden="true" />
            <span class="task-classify-label" aria-hidden="true">归类</span>
          </button>
          <button v-if="!mobile" type="button" aria-label="顺延一天" :disabled="isMutating(todo.id)" @click="$emit('postpone', todo)"><Repeat :size="16" /></button>
          <button v-if="!mobile" type="button" aria-label="删除待办" :disabled="isMutating(todo.id)" @click="$emit('delete', todo)"><Trash2 :size="16" /></button>
        </div>
        </div>
      </article>
      </template>
    </div>
    <footer v-if="bottomComposer" class="task-list-composer">
      <slot v-if="creating" name="create-row" />
      <button v-show="!creating" type="button" class="task-composer-trigger" aria-label="新建待办" @click="$emit('create')"><Plus :size="22" aria-hidden="true" /><span>添加待办…</span></button>
    </footer>
  </section>
</template>

<style scoped>
.todo-task-list { display:flex; flex:1; min-height:0; min-width:0; flex-direction:column; color:var(--td-text,#1c2939); overflow:hidden; }
.task-list-heading { display:flex; flex-shrink:0; min-height:52px; align-items:center; justify-content:space-between; gap:8px; padding:0 2px 4px; }
.task-list-heading h3 { display:flex; align-items:center; gap:8px; margin:0; font-size:15px; line-height:1.4; font-weight:650; letter-spacing:-.02em; }
.task-list-heading h3 span { display:inline-flex; min-width:22px; height:22px; padding:0 6px; align-items:center; justify-content:center; border-radius:6px; background:var(--td-raised,#edf0f4); color:var(--td-muted,#637084); font-size:11px; font-weight:600; }
button { display:inline-flex; min-width:44px; min-height:44px; align-items:center; justify-content:center; gap:4px; border:0; border-radius:10px; background:transparent; color:inherit; cursor:pointer; font-family:inherit; }
button:disabled { opacity:.55; cursor:wait; }
button:focus-visible { outline:2px solid var(--td-accent,#0f766e); outline-offset:-2px; }
button:active { background:var(--td-hover,#f0f5f4); }
.task-list-add { padding:0; }
.task-list-add > span { display:flex; height:32px; align-items:center; gap:5px; padding:0 11px; border-radius:9px; background:var(--td-accent,#0f766e); color:var(--td-on-accent,#fff); font-size:12px; font-weight:600; }
.task-list-hint { color:var(--td-muted,#637084); font-size:12px; }
.task-list-scroll { min-height:0; flex:1; overflow-y:auto; overscroll-behavior:contain; scrollbar-gutter:stable; padding:2px 2px 76px; }
.todo-task-list.is-creating .task-list-scroll { overflow-anchor:none; }
.task-list-row { position:relative; margin-bottom:8px; border:1px solid var(--td-line,#e6ebf0); border-radius:14px; overflow:hidden; background:var(--td-surface,#fff); }
.task-list-row-content { position:relative; display:flex; align-items:center; gap:2px; padding:10px 4px; background:var(--td-surface,#fff); }
.task-check { flex-shrink:0; color:var(--td-accent,#0f766e); }
.task-check > svg { stroke-width:1.7; }
.task-check[aria-pressed="true"] > svg { width:21px; height:21px; padding:3px; border-radius:50%; color:var(--td-on-accent,#fff); background:var(--td-accent,#0f766e); stroke-width:2.8; }
.task-list-copy { flex:1; min-width:0; }
.task-list-content { display:flex; min-height:44px; width:100%; flex-direction:column; align-items:flex-start; justify-content:center; gap:5px; padding:0 3px; text-align:left; background:transparent; }
.task-list-content:active { background:transparent; }
.task-list-title { width:100%; font-size:15px; font-weight:500; line-height:1.6; letter-spacing:0; overflow-wrap:anywhere; }
.task-list-title.is-completed { text-decoration:line-through; color:var(--td-muted,#637084); }
.task-list-metadata { display:flex; width:100%; min-width:0; flex-wrap:wrap; gap:3px 8px; color:var(--td-muted,#637084); font-size:12px; font-weight:400; line-height:1.5; }
.task-list-metadata > span { display:inline-flex; min-width:0; align-items:center; gap:3px; }
.task-list-metadata .task-attribution { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
.task-reminder { color:var(--td-accent,#0f766e); }
.task-list-actions { display:flex; flex-shrink:0; color:var(--td-muted,#637084); }
.task-list-actions button { min-width:44px; width:44px; min-height:44px; }
.task-classify-label { display:none; }
.is-mobile-row .task-list-title { font-size:16px; }
.is-mobile-row .task-list-row-content { transition:transform 200ms cubic-bezier(.2,.8,.2,1); touch-action:pan-y pinch-zoom; }
.is-mobile-row .task-list-row-content.is-swiping { transition:none; user-select:none; -webkit-user-select:none; }
.task-list-row > .task-swipe-delete { position:absolute; inset:0 0 0 auto; width:76px; display:flex; flex-direction:column; gap:4px; border-radius:0; background:#d92d4d; color:#fff; font-size:13px; font-weight:600; }
.task-list-row > .task-swipe-delete:disabled { opacity:1; }
.task-list-row > .task-swipe-delete:active { background:#c42e49; }
.task-list-empty { display:flex; min-height:200px; flex-direction:column; align-items:center; justify-content:center; gap:8px; text-align:center; color:var(--td-muted,#637084); font-size:12px; }
.task-empty-icon { display:grid; place-items:center; width:48px; height:48px; margin-bottom:6px; border-radius:16px; color:var(--td-accent,#0f766e); background:var(--td-accent-soft,#e7f4f0); }
.task-list-empty p { margin:0; color:var(--td-text,#1c2939); font-size:14px; font-weight:500; }
.is-unclassified { border:1px solid var(--td-line,#e6ebf0); border-radius:14px; background:var(--td-surface,#fff); }
.is-unclassified .task-list-heading { min-height:48px; padding:0 12px; }
.is-unclassified .task-list-heading h3 { font-size:13px; }
.is-unclassified .task-list-scroll { padding:0 6px 6px; }
.is-unclassified .task-list-row { margin-bottom:4px; border:0; }
.is-unclassified.is-empty .task-list-heading { min-height:62px; }
.is-unclassified.is-empty .task-list-scroll { display:none; }
.is-continuous .task-list-scroll { padding:0 0 16px; scrollbar-width:thin; scrollbar-gutter:auto; overflow-anchor:none; }
.task-group-heading { display:flex; min-height:44px; align-items:center; padding:0 max(16px,env(safe-area-inset-right)) 0 max(16px,env(safe-area-inset-left)); background:var(--td-group-surface,#e9eee7); }
.task-group-heading h3 { display:flex; align-items:center; gap:12px; margin:0; font-size:15px; line-height:1.4; font-weight:650; }
.task-group-heading h3 span { font-size:14px; font-weight:500; color:var(--td-group-count,#526f5c); }
.task-group-empty { margin:0; padding:20px 16px 24px; color:var(--td-muted,#637084); font-size:13px; }
.is-continuous .task-list-row { margin:0; border:0; border-bottom:1px solid var(--td-line,#d8dfd8); border-radius:0; }
.is-continuous .task-list-row-content { min-height:52px; padding:4px max(8px,env(safe-area-inset-right)) 4px max(8px,env(safe-area-inset-left)); gap:2px; }
.is-continuous .task-list-title { font-size:16px; font-weight:600; line-height:1.55; }
.is-continuous .task-list-content { gap:3px; }
.is-continuous .task-list-metadata { gap:2px 8px; }
.is-continuous .task-check { color:var(--td-accent,#0b645b); }
.is-continuous .task-list-actions { padding-right:2px; }
.task-list-composer { display:flex; flex:0 0 calc(76px + env(safe-area-inset-bottom)); height:calc(76px + env(safe-area-inset-bottom)); align-items:center; padding:10px max(12px,env(safe-area-inset-right)) calc(14px + env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left)); box-sizing:border-box; }
.task-composer-trigger { width:100%; min-height:52px; justify-content:flex-start; gap:12px; padding:0 16px; border-radius:26px; background:var(--td-composer,#e0e9df); color:var(--td-muted,#637084); font-size:16px; font-weight:400; }
.task-composer-trigger svg { flex-shrink:0; color:var(--td-accent,#0b645b); }
@media (prefers-reduced-motion:reduce) { .is-mobile-row .task-list-row-content { transition:none; } }
</style>
