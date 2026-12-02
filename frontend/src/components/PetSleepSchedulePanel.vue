<script setup>
import {ref,watch} from "vue";
const props=defineProps({state:{type:Object,required:true}});
const emit=defineEmits(["enabled","times"]);
const bedtime=ref(props.state.bedtime),wakeTime=ref(props.state.wakeTime);
watch(()=>[props.state.bedtime,props.state.wakeTime],([bed,wake])=>{bedtime.value=bed;wakeTime.value=wake;});
</script>
<template><details class="sleep-schedule-panel"><summary><strong>作息时间</strong><span>{{ state.enabled?state.bedtime+'–'+state.wakeTime:'未开启' }}</span></summary><div class="sleep-settings">
 <label class="sleep-switch"><span>每天定时回窝睡觉</span><input type="checkbox" role="switch" aria-label="开启定时作息" :checked="state.enabled" @change="emit('enabled',$event.target.checked)"/></label>
 <form @submit.prevent="emit('times',{bedtime,wakeTime})"><div class="sleep-times"><label>就寝<input v-model="bedtime" type="time" required aria-label="每天就寝时间"/></label><label>起床<input v-model="wakeTime" type="time" required aria-label="每天起床时间"/></label></div><button type="submit">保存作息</button></form>
 <p v-if="state.error" class="sleep-error" role="alert">{{ state.error }}</p><p role="status">{{ state.status }}</p>
 <small>按设备本地时间执行，包含五位经典伙伴。暂停自由串门仍会按时就寝；手动操作后暂缓2分钟。起床或关闭作息只叫醒作息安排睡下的伙伴。设置仅在当前浏览器记住，重回页面会补算。</small>
 </div></details></template>
<style scoped>
.sleep-schedule-panel{border:1px solid var(--pet-line);border-radius:10px;background:var(--pet-panel);font-size:12px}.sleep-schedule-panel summary{display:flex;align-items:center;gap:8px;min-height:44px;padding:6px 10px;cursor:pointer;list-style:none}.sleep-schedule-panel summary::-webkit-details-marker{display:none}.sleep-schedule-panel summary::after{content:'⌄';color:var(--pet-muted)}.sleep-schedule-panel[open] summary::after{content:'⌃'}.sleep-schedule-panel strong{margin-right:auto;color:var(--pet-ink)}.sleep-schedule-panel summary span{color:var(--pet-accent);font-variant-numeric:tabular-nums}.sleep-settings{display:grid;gap:8px;padding:0 10px 10px;min-width:0}.sleep-switch{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;color:var(--pet-ink);cursor:pointer}.sleep-switch input{width:20px;height:20px;accent-color:var(--pet-accent);flex-shrink:0}.sleep-settings form{display:grid;gap:8px;min-width:0}.sleep-times{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.sleep-times label{display:grid;gap:4px;min-width:0;color:var(--pet-muted)}.sleep-times input{box-sizing:border-box;width:100%;min-width:0;min-height:44px;border:1px solid var(--pet-line);border-radius:8px;padding:6px;background:var(--pet-panel);color:var(--pet-ink);font:inherit;font-variant-numeric:tabular-nums}.sleep-settings button{min-height:44px;border:1px solid var(--pet-line);border-radius:8px;background:var(--pet-soft);color:var(--pet-accent);font:inherit;cursor:pointer}.sleep-settings p{margin:0;color:var(--pet-muted);line-height:1.5}.sleep-settings p.sleep-error{color:var(--pet-warn)}.sleep-settings small{font-size:11px;color:var(--pet-muted);line-height:1.5}.sleep-schedule-panel :is(summary,button,input):focus-visible{outline:2px solid var(--pet-accent);outline-offset:2px}
</style>
