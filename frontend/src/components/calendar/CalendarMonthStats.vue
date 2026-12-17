<script setup>
defineProps({ month: { type: Object, required: true } });
</script>

<template>
  <span>工作 <b>{{ month.work }}</b> 天</span>
  <span>休息 <b class="rest-count">{{ month.rest }}</b> 天</span>
  <span>补班 <b class="shift-count">{{ month.shifts.length }}</b> 天</span>
</template>
