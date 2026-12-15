<script setup>
defineProps({ almanac: Boolean, annual: Boolean, enabled: Boolean, unified: Boolean });
</script>
<template>
  <div class="legend">
    <template v-if="annual"
      ><span><b class="sample chosen"></b>选中</span><span><b class="sample"></b>今天</span></template
    >
    <span><b class="flag off" aria-hidden="true">休</b>放假</span
    ><span><b class="flag on" aria-hidden="true">班</b>调休上班</span>
    <span v-if="!almanac"
      ><em class="point event-point"></em>{{ unified ? (annual ? "有事项" : "时段与全天") : "日程" }}</span
    >
    <template v-if="enabled && !almanac"
      ><span><em class="point teal"></em>{{ unified ? "未定时" : "待办" }}</span></template
    >
  </div>
</template>
