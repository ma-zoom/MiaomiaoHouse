<script setup>
import {computed} from "vue";
import PetFeedbackToast from "./PetFeedbackToast.vue";
const props=defineProps({session:Object,roomActive:Boolean});
const feedback=computed(()=>props.session?.commands?.feedback||{});
const visible=computed(()=>!props.roomActive&&!props.session?.commands?.hasQuickPanel&&feedback.value.active);
async function retry(){const commands=props.session.commands;if(commands.state.pending)await commands.retry(commands.state.origin);else{commands.clearFeedback();try{await props.session.refresh();}catch{}}}
</script>
<template><Teleport to="body"><div class="pet-command-feedback"><PetFeedbackToast v-if="visible" v-bind="feedback" @retry="retry" @dismiss="session.commands.dismissFeedback()" /></div></Teleport></template>
<style scoped>
.pet-command-feedback{display:contents;--pet-panel:#fffdf9;--pet-ink:#44384f;--pet-muted:#736978;--pet-line:#e3dbd5;--pet-soft:#f0eaf6;--pet-accent:#8b68a8;--pet-warn:#965c30}html.dark .pet-command-feedback{--pet-panel:#222735;--pet-ink:#ece5ef;--pet-muted:#beb5c5;--pet-line:#3b3d4b;--pet-soft:#343047;--pet-accent:#b79acd;--pet-warn:#e4b079}
</style>
