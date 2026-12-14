<script setup>
defineProps({ days: Array });
defineEmits(["select"]);
</script>
<template>
  <div class="strip" role="group" aria-label="本周日期">
    <button
      v-for="(day, index) in days"
      :key="index"
      :class="day?.style"
      :disabled="!day"
      :aria-label="day?.aria"
      :aria-pressed="day?.selected"
      :aria-current="day?.today ? 'date' : undefined"
      @click="$emit('select', day.date)"
    >
      <template v-if="day"
        ><small>{{ day.weekday }}</small
        ><b>{{ day.day }}</b
        ><em v-if="day.tasks.length || day.events.length" class="point"></em
      ></template>
    </button>
  </div>
</template>
