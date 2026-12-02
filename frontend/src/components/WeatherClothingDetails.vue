<script setup>
import { Glasses, Hand, Sun, Umbrella } from "@lucide/vue";
defineProps({ guide: { type: Object, required: true }, full: Boolean });
const icons = { umbrella: Umbrella, glasses: Glasses, hat: Sun, gloves: Hand };
</script>

<template>
  <div class="weather-clothing-details" :class="{ 'is-full': full }">
    <div class="clothing-overview">
      <p class="clothing-basis">{{ guide.basis }}</p>
      <div class="clothing-comfort">
        <div class="clothing-comfort-track" role="img" :aria-label="guide.label"><i :style="{ left: guide.position + '%' }"></i></div>
        <div class="clothing-comfort-label"><span>注意保暖</span><strong>{{ guide.label }}</strong><span>穿着清爽</span></div>
      </div>
    </div>
    <section class="clothing-outfit" aria-label="详细穿衣建议">
      <h4>穿衣建议</h4>
      <dl class="clothing-grid"><div v-for="item in guide.clothing" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div></dl>
    </section>
    <section class="clothing-carry" aria-label="随身携带建议">
      <h4>随身携带</h4>
      <div class="clothing-items">
        <div v-for="item in guide.items" :key="item.key" class="clothing-item" :class="{ 'is-advised': item.advised }" :title="item.reason">
          <svg v-if="item.key==='mask'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 7q7-5 14 0v8q-7 7-14 0Z M5 8C0 5 0 16 5 15 M19 8c5-3 5 8 0 7 M8 10h8 M8 13h8"/></svg>
          <component v-else :is="icons[item.key]" :size="20" stroke-width="1.6" aria-hidden="true"/>
          <span>{{ item.label }}</span><strong>{{ item.status }}</strong>
        </div>
      </div>
    </section>
    <section class="clothing-notes" aria-label="温馨提示"><h4>温馨提示</h4><p>{{ guide.notes.join(' ') }}</p><p v-if="full" class="clothing-reference">{{ guide.travel }}。结合个人体感调整穿着；口罩请按个人需要选择。</p></section>
  </div>
</template>

<style scoped>
.weather-clothing-details { --clothing-ink:#334155;--clothing-muted:#64748b;--clothing-border:rgb(148 163 184 / .2);--clothing-tile:rgb(148 163 184 / .08);color:var(--clothing-ink);display:flex;flex-direction:column;gap:8px;min-width:0;font-size:11px; }
.clothing-overview{display:flex;flex-direction:column;gap:inherit;flex-shrink:0;}
.clothing-basis{flex:0 0 auto;margin:0;color:var(--clothing-muted);font-size:10px;line-height:14px;}
.clothing-comfort-track{height:6px;border-radius:8px;background:linear-gradient(90deg,#1677ff,#06b6d4,#34d399,#eab308,#fb923c);position:relative;margin:3px 4px 6px;}.clothing-comfort-track i{position:absolute;top:50%;width:12px;height:12px;border-radius:50%;background:white;border:2px solid #cbd5e1;transform:translate(-50%,-50%);box-shadow:0 1px 4px #0002;}
.clothing-comfort-label{display:flex;justify-content:space-between;gap:4px;font-size:9px;line-height:14px;color:var(--clothing-muted);}.clothing-comfort-label strong{color:var(--clothing-ink);font-weight:600;font-size:10px;}.clothing-comfort-label>span{display:none;}
h4{font-size:11px;font-weight:700;line-height:16px;margin:0 0 5px;}.clothing-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 9px;margin:0;}.clothing-grid>div{display:grid;grid-template-columns:22px minmax(0,1fr);gap:4px;align-items:baseline;}.clothing-grid dt{color:var(--clothing-muted);font-size:10px;line-height:15px;}.clothing-grid dd{margin:0;line-height:15px;font-weight:500;overflow-wrap:anywhere;}
.clothing-items{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;}.clothing-item{display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px 1px;border-radius:8px;background:var(--clothing-tile);color:var(--clothing-muted);font-size:9px;line-height:12px;}.clothing-item strong{font-size:9px;font-weight:500;white-space:nowrap;}.clothing-item.is-advised{color:#0f766e;background:rgb(20 184 166 / .12);}.clothing-item.is-advised strong{font-weight:700;}
.clothing-notes{border-top:1px solid var(--clothing-border);padding-top:7px;}.clothing-notes p{font-size:10px;line-height:15px;margin:0;}.clothing-reference{color:var(--clothing-muted);margin-top:10px!important;}
:global(html.dark .weather-clothing-details),:global(.weather-local-night .weather-clothing-details){--clothing-ink:#e2e8f0;--clothing-muted:#b4c4d8;--clothing-tile:rgb(148 163 184 / .12);}
:global(html.dark .clothing-item.is-advised),:global(.weather-local-night .clothing-item.is-advised){color:#5eead4;}
.is-full{font-size:14px;gap:18px;}.is-full .clothing-basis{font-size:13px;line-height:20px;}.is-full h4{font-size:15px;line-height:22px;margin-bottom:10px;}.is-full .clothing-grid{gap:14px 18px;}.is-full .clothing-grid>div{grid-template-columns:30px minmax(0,1fr);gap:8px;}.is-full .clothing-grid dt,.is-full .clothing-grid dd{font-size:14px;line-height:22px;}.is-full .clothing-items{gap:8px;}.is-full .clothing-item{padding:12px 2px;font-size:12px;line-height:18px;gap:5px;}.is-full .clothing-item strong{font-size:11px;}.is-full .clothing-item svg{width:26px;height:26px;}.is-full .clothing-notes p{font-size:14px;line-height:1.7;}.is-full .clothing-comfort-label>span{display:inline;}.is-full .clothing-comfort-label strong{font-size:12px;}.is-full .clothing-comfort-label{font-size:11px;}
@container weather-life (min-width:0px){
  .weather-clothing-details:not(.is-full){gap:6px;font-size:11px;}
  .weather-clothing-details:not(.is-full) .clothing-overview{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px 8px;}
  .weather-clothing-details:not(.is-full) .clothing-basis{grid-column:1;grid-row:1;font-size:11px;line-height:15px;}
  .weather-clothing-details:not(.is-full) .clothing-comfort{display:contents;}
  .weather-clothing-details:not(.is-full) .clothing-comfort-track{grid-column:1 / -1;grid-row:2;margin:1px 2px;}
  .weather-clothing-details:not(.is-full) .clothing-comfort-label{grid-column:2;grid-row:1;justify-content:flex-end;font-size:10px;line-height:14px;}
  .weather-clothing-details:not(.is-full) .clothing-comfort-label strong{font-size:10.5px;white-space:nowrap;padding:1px 7px;border-radius:999px;background:rgba(148,163,184,0.14);}
  .weather-clothing-details:not(.is-full) .clothing-outfit h4,
  .weather-clothing-details:not(.is-full) .clothing-carry h4,
  .weather-clothing-details:not(.is-full) .clothing-notes h4{display:none;}
  .weather-clothing-details:not(.is-full) .clothing-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;}
  .weather-clothing-details:not(.is-full) .clothing-grid>div{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;padding:5px 8px;border-radius:9px;border:1px solid rgba(148,163,184,0.2);background:rgba(255,255,255,0.34);gap:2px;min-width:0;}
  .weather-clothing-details:not(.is-full) .clothing-grid dt{font-size:10px;line-height:13px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dd{font-size:11px;line-height:14px;font-weight:600;}
  .weather-clothing-details:not(.is-full) .clothing-items{gap:5px;}
  .weather-clothing-details:not(.is-full) .clothing-item{font-size:10px;padding:4px 2px;gap:2px;line-height:13px;border-radius:9px;border:1px solid rgba(148,163,184,0.18);background:rgba(255,255,255,0.3);}
  .weather-clothing-details:not(.is-full) .clothing-item.is-advised{border-color:rgba(20,184,166,0.32);background:rgba(20,184,166,0.12);}
  .weather-clothing-details:not(.is-full) .clothing-item :deep(svg){width:15px;height:15px;}
  .weather-clothing-details:not(.is-full) .clothing-item strong{font-size:9.5px;}
  .weather-clothing-details:not(.is-full) .clothing-notes{border-top:0;padding-top:1px;}
  .weather-clothing-details:not(.is-full) .clothing-notes p{font-size:10.5px;line-height:15px;color:var(--clothing-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
  :global(html.dark .weather-clothing-details:not(.is-full) .clothing-grid>div),
  :global(.weather-local-night .weather-clothing-details:not(.is-full) .clothing-grid>div),
  :global(html.dark .weather-clothing-details:not(.is-full) .clothing-item),
  :global(.weather-local-night .weather-clothing-details:not(.is-full) .clothing-item){background:rgba(15,23,42,0.34);border-color:rgba(148,163,184,0.2);}
  :global(html.dark .weather-clothing-details:not(.is-full) .clothing-item.is-advised),
  :global(.weather-local-night .weather-clothing-details:not(.is-full) .clothing-item.is-advised){background:rgba(20,184,166,0.16);border-color:rgba(94,234,212,0.28);}
}
@media(min-width:1280px) and (max-height:940px){
  .weather-clothing-details:not(.is-full){gap:5px;}
  .weather-clothing-details:not(.is-full) .clothing-item{padding-block:3px;}
  .weather-clothing-details:not(.is-full) .clothing-grid{gap:5px;}
}
@media(min-width:1280px) and (max-height:875px){
  .weather-clothing-details:not(.is-full){gap:3px;}
  .weather-clothing-details:not(.is-full) .clothing-notes{display:none;}
  .weather-clothing-details:not(.is-full) .clothing-overview{gap:2px 6px;}
  .weather-clothing-details:not(.is-full) .clothing-grid{gap:4px;}
  .weather-clothing-details:not(.is-full) .clothing-grid>div{padding:4px 6px;gap:1px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dt{font-size:9.5px;line-height:12px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dd{font-size:10.5px;line-height:13px;}
  .weather-clothing-details:not(.is-full) .clothing-item{padding-block:2px;}
}
@media(min-width:1280px) and (max-height:800px){
  .weather-clothing-details:not(.is-full){gap:2px;}
  .weather-clothing-details:not(.is-full) .clothing-grid{gap:4px;}
  .weather-clothing-details:not(.is-full) .clothing-grid>div{padding:3px 5px;gap:1px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dt{font-size:9px;line-height:11.5px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dd{font-size:10px;line-height:12.5px;}
  .weather-clothing-details:not(.is-full) .clothing-item{display:grid;grid-template-columns:auto auto;justify-content:center;align-items:center;gap:1px 2px;padding:2px;font-size:9.5px;line-height:12px;}
  .weather-clothing-details:not(.is-full) .clothing-item :deep(svg){width:12px;height:12px;}
  .weather-clothing-details:not(.is-full) .clothing-item strong{grid-column:1 / -1;justify-self:center;font-size:9px;line-height:11px;}
}
@media(max-width:820px){.weather-clothing-details{font-size:13px;gap:16px;}.clothing-basis{font-size:12px;line-height:18px;}.clothing-comfort-track{height:8px;margin-bottom:10px;}.clothing-comfort-track i{width:17px;height:17px;}.clothing-comfort-label{font-size:10px;}.clothing-comfort-label>span{display:inline;}.clothing-comfort-label strong{font-size:11px;}h4{font-size:13px;line-height:20px;margin-bottom:8px;}.clothing-grid{gap:12px;}.clothing-grid>div{grid-template-columns:26px minmax(0,1fr);gap:6px;}.clothing-grid dt,.clothing-grid dd{font-size:13px;line-height:20px;}.clothing-items{gap:6px;}.clothing-item{font-size:11px;line-height:16px;padding:9px 1px;gap:5px;}.clothing-item strong{font-size:10px;}.clothing-item svg{width:24px;height:24px;}.clothing-notes p{font-size:13px;line-height:1.65;}}
@container weather-life (max-height:285px){
  .weather-clothing-details:not(.is-full){gap:3px;}
  .weather-clothing-details:not(.is-full) .clothing-notes{display:none;}
  .weather-clothing-details:not(.is-full) .clothing-item{padding-block:2px;}
  .weather-clothing-details:not(.is-full) .clothing-grid{row-gap:2px;}
}
@container weather-life (min-height:370px){
  .weather-clothing-details:not(.is-full){gap:8px;font-size:11.5px;}
  .weather-clothing-details:not(.is-full) .clothing-basis{font-size:11.5px;line-height:16px;}
  .weather-clothing-details:not(.is-full) .clothing-comfort-label strong{font-size:11px;}
  .weather-clothing-details:not(.is-full) .clothing-grid{gap:6px;}
  .weather-clothing-details:not(.is-full) .clothing-grid>div{padding:6px 9px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dt{font-size:10.5px;line-height:14px;}
  .weather-clothing-details:not(.is-full) .clothing-grid dd{font-size:11.5px;line-height:15px;}
  .weather-clothing-details:not(.is-full) .clothing-item{padding-block:5px;gap:3px;font-size:10.5px;line-height:14px;}
  .weather-clothing-details:not(.is-full) .clothing-item :deep(svg){width:17px;height:17px;}
  .weather-clothing-details:not(.is-full) .clothing-item strong{font-size:10px;}
  .weather-clothing-details:not(.is-full) .clothing-notes{display:block;}
  .weather-clothing-details:not(.is-full) .clothing-notes p{font-size:11px;line-height:16px;}
}
</style>
