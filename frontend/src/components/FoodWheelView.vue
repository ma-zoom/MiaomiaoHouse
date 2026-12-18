<script setup>
import { onBeforeUnmount, onMounted, ref, computed, nextTick, watch } from "vue";
import { Sparkles, Trash2, Plus, Volume2, VolumeX, RotateCcw, HelpCircle, Utensils, Award, Compass, Layers, PanelRightClose, PanelRightOpen, MapPin, Search } from "@lucide/vue";
import { getFoodRecipes, syncFoodRecipes, getFoodRecipesNearby } from "../api/client.js";
import { getScopedStorageItem, getStorageItem, setScopedStorageItem, setStorageItem } from "../utils/userStorage.js";
import { isDark } from "../theme.js";
import { compactFan } from "../utils/foodCardLayout.js";

const props = defineProps({
  sessionToken: {
    type: String,
    required: true
  },
  storageScope: {
    type: String,
    default: "anonymous"
  }
});

// 默认精选食谱 (山东常见与全国通用的高频日常外卖)
const DEFAULT_RECIPES = [
  { id: "d1", name: "黄焖鸡米饭", weight: 3 },
  { id: "d2", name: "把子肉饭", weight: 3 },
  { id: "d3", name: "排骨米饭", weight: 3 },
  { id: "d4", name: "麻辣烫", weight: 3 },
  { id: "d5", name: "麦当劳", weight: 3 },
  { id: "d6", name: "肯德基", weight: 3 },
  { id: "d7", name: "川味冒菜", weight: 3 },
  { id: "d8", name: "烤肉拌饭", weight: 3 },
  { id: "d9", name: "韩式炸鸡", weight: 3 },
  { id: "d10", name: "螺蛳粉", weight: 3 },
  { id: "d11", name: "兰州牛肉面", weight: 3 },
  { id: "d12", name: "中式煲仔饭", weight: 3 },
  { id: "d13", name: "过桥米线", weight: 3 },
  { id: "d14", name: "铁板炒饭", weight: 3 },
  { id: "d15", name: "轻食沙拉", weight: 3 },
  { id: "d16", name: "水饺馄饨", weight: 3 }
];

// 核心配置面板展开折叠控制 (默认右侧折叠，提供全屏大视野)
const isConfigPanelOpen = ref(false);
const configPanel = ref(null);
const configTrigger = ref(null);
const configMedia = window.matchMedia("(min-width: 1024px)");
const wideLayout = ref(configMedia.matches);
const configDocked = computed(() => isConfigPanelOpen.value && wideLayout.value);
const playStage = ref(null);
const stageSize = ref({ width: 0, height: 0 });
let stageObserver;

// 双重玩法模式：'wheel' (经典转盘) 和 'cards' (3D 魔法卡牌)
const playMode = ref("cards");

// 食谱配置选项卡：'recommended'（精选推荐） 和 'custom'（自定义我的）
const activeTab = ref("recommended");

// 数据状态
const dbRecipes = ref([]); // 数据库保存的食谱
const isLoading = ref(false);
const recipeSyncError = "同步失败，请检查网络";
const saveStatus = ref(""); // 保存状态文案

// 新增的随机打乱状态与 Fisher-Yates 随机算法
const shuffledRecommendedRecipes = ref([]);

function shuffleArray(array) {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function refreshRecommendedRecipes() {
  shuffledRecommendedRecipes.value = shuffleArray(DEFAULT_RECIPES);
}

// 数据源
const currentRecipes = computed(() => {
  if (activeTab.value === "recommended") {
    return shuffledRecommendedRecipes.value;
  }
  return dbRecipes.value;
});

// 限制前 25 项进入游戏决定（防止卡牌堆叠过多，并在转盘上表现最佳）
const activeRecipes = computed(() => {
  return currentRecipes.value.slice(0, 25);
});

// 新增食谱表单
const newRecipeName = ref("");
const newRecipeWeight = ref(3);

// 声音与动效配置
const isMuted = ref(getScopedStorageItem("food_wheel_muted", props.storageScope) === "true");
const spinDuration = ref(4000); // 旋转时长（毫秒）

// 决定结果状态
const isSpinning = ref(false);
const spinResult = ref(null); // 抽中结果
const showResultDialog = ref(false);

// Canvas 元素引用
const wheelCanvasRef = ref(null);
const confettiCanvasRef = ref(null);

// 动画变量
let currentRotation = 0; // 弧度
let animationFrameId = null;
let confettiFrameId = null;

// 音效 Context
const audioCtxRef = ref(null);

// ---------------- 3D 魔法卡牌模式专有状态 ----------------
const cardState = ref("spread"); // 默认为 'spread'，使得刚进入时免洗牌直接抽取
const tarotCards = ref([]);
const shuffleStep = ref(false);
const selectedCardIndex = ref(null);
const currentPreviewIndex = ref(null); // 当前被预览的落选卡片索引 (只支持单个预览)
let cardTimers = [];

// 局域网非安全上下文安全 UUID 生成器 (回退保护)
function generateUUID() {
  if (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// 初始化卡牌结构
function initTarotCards() {
  const list = activeRecipes.value;
  tarotCards.value = list.map((item, idx) => ({
    id: item.id || generateUUID(),
    name: item.name,
    weight: item.weight,
    tempName: item.name, // 翻转时展示的临时文字
    isFlipped: false,    // 是否翻转正面
    isFaded: false,      // 是否淡出
    isWinner: false      // 是否是选中的那一项
  }));
}

// 纸屑粒子库 (Confetti)
class ConfettiParticle {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    const angle = Math.random() * Math.PI * 2;
    const speed = 4.5 + Math.random() * 7;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed - 2.5; // 向上偏斜
    this.color = ["#FF6B6B", "#4D96FF", "#6BCB77", "#FFD93D", "#9B5DE5", "#F15BB5", "#00F5D4"][
      Math.floor(Math.random() * 7)
    ];
    this.size = 5 + Math.random() * 5;
    this.rotation = Math.random() * 360;
    this.rotationSpeed = (Math.random() - 0.5) * 12;
    this.opacity = 1;
    this.gravity = 0.15;
    this.resistance = 0.97;
  }

  update() {
    this.x += this.vx;
    this.y += this.vy;
    this.vx *= this.resistance;
    this.vy *= this.resistance;
    this.vy += this.gravity;
    this.rotation += this.rotationSpeed;
    this.opacity -= 0.015;
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate((this.rotation * Math.PI) / 180);
    ctx.globalAlpha = Math.max(0, this.opacity);
    ctx.fillStyle = this.color;
    ctx.fillRect(-this.size / 2, -this.size / 2, this.size, this.size);
    ctx.restore();
  }
}

const particles = ref([]);

// 渐变颜色库
const SHADE_COLORS = [
  { from: "#FF5E62", to: "#FF9966" }, // 橙红
  { from: "#4E65FF", to: "#92EFFD" }, // 蓝青
  { from: "#11998e", to: "#38ef7d" }, // 翠绿
  { from: "#F3904F", to: "#E96479" }, // 温润橙粉
  { from: "#9B5DE5", to: "#F15BB5" }, // 魅幻紫粉
  { from: "#f75c03", to: "#f1c40f" }, // 耀眼金黄
  { from: "#00F5D4", to: "#4D96FF" }, // 湖蓝绿
  { from: "#FF9F1C", to: "#FFBF69" }  // 温阳橙
];

// 获取列表权重总值
const totalWeight = computed(() => {
  return activeRecipes.value.reduce((sum, item) => sum + Number(item.weight), 0);
});

// 音效播放
function playClickSound() {
  if (isMuted.value) return;
  try {
    if (!audioCtxRef.value) {
      audioCtxRef.value = new (window.AudioContext || window.webkitAudioContext)();
    }
    const ctx = audioCtxRef.value;
    if (ctx.state === "suspended") {
      ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(600, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(120, ctx.currentTime + 0.04);

    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.04);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.04);
  } catch (err) {
    // 忽略音频环境阻塞错误
  }
}

// 切换静音
function toggleMute() {
  isMuted.value = !isMuted.value;
  setScopedStorageItem("food_wheel_muted", props.storageScope, String(isMuted.value));
}

// 小屏使用原生模态层，关闭时让焦点回到入口。桌面配置舱与玩法区并排。
function syncConfigLayout() {
  wideLayout.value = configMedia.matches;
}

watch([isConfigPanelOpen, wideLayout], ([open, wide], [wasOpen]) => {
  if (open && !wide) configPanel.value?.showModal();
  if (!open && wasOpen) configTrigger.value?.focus({ preventScroll: true });
}, { flush: "post" });

function handleToggleConfig() {
  isConfigPanelOpen.value = !isConfigPanelOpen.value;
}

// 获取自定义食谱列表
async function fetchDbRecipes() {
  isLoading.value = true;
  try {
    const res = await getFoodRecipes(props.sessionToken);
    dbRecipes.value = res.items || [];
    // 若数据库为空，则一键克隆推荐食谱入库
    if (dbRecipes.value.length === 0) {
      dbRecipes.value = DEFAULT_RECIPES.map((item, idx) => ({
        id: generateUUID(),
        name: item.name,
        weight: item.weight,
        sequence: idx
      }));
      await saveRecipesToDb(dbRecipes.value);
    }
  } catch (err) {
    console.error("加载食谱失败:", err);
  } finally {
    isLoading.value = false;
    initTarotCards();
    nextTick(() => {
      drawWheel();
      resizeCanvas();
    });
  }
}

// 防抖保存定时器
let saveDebounceTimer = null;
function triggerAutoSave() {
  saveStatus.value = "保存中...";
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(async () => {
    try {
      await saveRecipesToDb(dbRecipes.value);
      saveStatus.value = "数据已同步";
      setTimeout(() => {
        if (saveStatus.value === "数据已同步") saveStatus.value = "";
      }, 3000);
    } catch (err) {
      saveStatus.value = recipeSyncError;
    }
  }, 1000);
}

async function saveRecipesToDb(recipesList) {
  await syncFoodRecipes(props.sessionToken, recipesList);
}

// 一键加载推荐
async function loadDefaultPreset() {
  if (confirm("确定要将我的自定义食谱恢复为精选推荐吗？这会覆盖当前的数据。")) {
    dbRecipes.value = DEFAULT_RECIPES.map((item, idx) => ({
      id: generateUUID(),
      name: item.name,
      weight: item.weight,
      sequence: idx
    }));
    await saveRecipesToDb(dbRecipes.value);
    saveStatus.value = "已重置为默认推荐";
    setTimeout(() => (saveStatus.value = ""), 3000);
    initTarotCards();
    drawWheel();
  }
}

// 清空自定义食谱
async function clearAllCustom() {
  if (confirm("确定清空全部自定义食谱吗？")) {
    dbRecipes.value = [];
    await saveRecipesToDb(dbRecipes.value);
    saveStatus.value = "已清空";
    setTimeout(() => (saveStatus.value = ""), 3000);
    initTarotCards();
    drawWheel();
  }
}

// 添加食谱
function addRecipe() {
  const name = newRecipeName.value.trim();
  if (!name) return;
  if (name.length > 20) {
    alert("菜品名称不能超过 20 个字");
    return;
  }
  const weight = Math.max(1, Math.min(10, Math.round(newRecipeWeight.value)));
  dbRecipes.value.push({
    id: generateUUID(),
    name,
    weight,
    sequence: dbRecipes.value.length
  });
  newRecipeName.value = "";
  newRecipeWeight.value = 3;
  triggerAutoSave();
  initTarotCards();
  drawWheel();
}

// 删除食谱
function deleteRecipe(id) {
  dbRecipes.value = dbRecipes.value.filter((item) => item.id !== id);
  dbRecipes.value.forEach((item, idx) => {
    item.sequence = idx;
  });
  triggerAutoSave();
  initTarotCards();
  drawWheel();
}

// 权重更新
function handleWeightChange() {
  triggerAutoSave();
  drawWheel();
}

// 修改菜品名字
function handleNameChange(item) {
  item.name = item.name.trim();
  if (!item.name) {
    item.name = "未命名菜品";
  }
  triggerAutoSave();
  initTarotCards();
  drawWheel();
}

// 绘制大转盘
function drawWheel() {
  if (playMode.value !== "wheel") return;
  const canvas = wheelCanvasRef.value;
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  const { width, height } = canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, width, height);

  const cx = width / 2;
  const cy = height / 2;
  const outerRadius = Math.min(width, height) / 2 - 15;
  const innerRadius = 55;
  const palette = isDark.value
    ? {
        emptyFill: "rgba(30, 41, 59, 0.72)",
        emptyStroke: "rgba(148, 163, 184, 0.38)",
        emptyText: "#cbd5e1",
        sectorDivider: "rgba(15, 23, 42, 0.56)",
        outerRing: "rgba(148, 163, 184, 0.52)",
        outerShadow: "rgba(15, 23, 42, 0.72)",
        buttonCenter: "#1e293b",
        buttonMiddle: "#172033",
        buttonEdge: "#0f766e",
        buttonStroke: "rgba(153, 246, 228, 0.72)",
        buttonText: "#ccfbf1"
      }
    : {
        emptyFill: "rgba(148, 163, 184, 0.08)",
        emptyStroke: "rgba(148, 163, 184, 0.25)",
        emptyText: "#64748b",
        sectorDivider: "rgba(255, 255, 255, 0.45)",
        outerRing: "rgba(255, 255, 255, 0.65)",
        outerShadow: "rgba(148, 163, 184, 0.1)",
        buttonCenter: "#ffffff",
        buttonMiddle: "#f8fafc",
        buttonEdge: "#3b82f6",
        buttonStroke: "rgba(255, 255, 255, 0.9)",
        buttonText: "#1d4ed8"
      };

  const list = activeRecipes.value;
  if (list.length === 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
    ctx.fillStyle = palette.emptyFill;
    ctx.fill();
    ctx.strokeStyle = palette.emptyStroke;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = palette.emptyText;
    ctx.font = "bold 16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("暂无食谱，请在右侧添加", cx, cy);
    ctx.restore();
    return;
  }

  const total = totalWeight.value;
  let startAngle = currentRotation;

  list.forEach((item, index) => {
    const angleRatio = Number(item.weight) / total;
    const sectorAngle = angleRatio * Math.PI * 2;
    const endAngle = startAngle + sectorAngle;

    ctx.save();

    // 绘制扇区
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerRadius, startAngle, endAngle);
    ctx.closePath();

    const shade = SHADE_COLORS[index % SHADE_COLORS.length];
    const grad = ctx.createRadialGradient(cx, cy, innerRadius, cx, cy, outerRadius);
    grad.addColorStop(0, shade.from);
    grad.addColorStop(1, shade.to || shade.from);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = palette.sectorDivider;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 绘制文字
    ctx.save();
    ctx.translate(cx, cy);
    const midAngle = startAngle + sectorAngle / 2;
    ctx.rotate(midAngle);

    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
    ctx.shadowBlur = 4;

    // 动态调整字号和截取字数以防止文字重叠（支持高达25个扇区）
    let fontSize = "14px";
    let truncateLen = 7;
    if (list.length > 18) {
      fontSize = "10px";
      truncateLen = 4;
    } else if (list.length > 12) {
      fontSize = "12px";
      truncateLen = 5;
    }
    ctx.font = `bold ${fontSize} Outfit, Inter, system-ui, sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    let name = item.name;
    if (name.length > truncateLen) {
      name = name.slice(0, truncateLen - 1) + "...";
    }

    ctx.fillText(name, outerRadius - 30, 0);
    ctx.restore();

    startAngle = endAngle;
    ctx.restore();
  });

  // 绘制圆环与发光闪烁点
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 4, 0, Math.PI * 2);
  ctx.strokeStyle = palette.outerRing;
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius + 8, 0, Math.PI * 2);
  ctx.strokeStyle = palette.outerShadow;
  ctx.lineWidth = 4;
  ctx.stroke();

  const dotCount = 24;
  for (let i = 0; i < dotCount; i++) {
    const angle = (i * Math.PI * 2) / dotCount + (isSpinning.value ? currentRotation * 0.5 : 0);
    const rx = cx + Math.cos(angle) * (outerRadius + 4);
    const ry = cy + Math.sin(angle) * (outerRadius + 4);
    ctx.beginPath();
    ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
    
    ctx.fillStyle = (i + Math.floor(Date.now() / 250)) % 2 === 0 ? "#F59E0B" : "#3B82F6";
    ctx.shadowColor = (i + Math.floor(Date.now() / 250)) % 2 === 0 ? "#F59E0B" : "#3B82F6";
    ctx.shadowBlur = 3;
    ctx.fill();
  }
  ctx.restore();

  // 绘制 GO
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, innerRadius, 0, Math.PI * 2);
  const btnGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, innerRadius);
  btnGrad.addColorStop(0, palette.buttonCenter);
  btnGrad.addColorStop(0.3, palette.buttonMiddle);
  btnGrad.addColorStop(0.85, palette.buttonMiddle);
  btnGrad.addColorStop(1, palette.buttonEdge);
  ctx.fillStyle = btnGrad;
  ctx.shadowColor = "rgba(59, 130, 246, 0.35)";
  ctx.shadowBlur = 10;
  ctx.fill();

  ctx.strokeStyle = palette.buttonStroke;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = palette.buttonText;
  ctx.font = "black 20px Outfit, Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowBlur = 0;
  ctx.fillText("GO", cx, cy);
  ctx.restore();
}

// 决定美食分配函数
function getWinnerRecipe() {
  const list = activeRecipes.value;
  const total = totalWeight.value;
  const randVal = Math.random() * total;
  let accumulated = 0;
  
  for (let i = 0; i < list.length; i++) {
    accumulated += Number(list[i].weight);
    if (randVal <= accumulated) {
      return list[i];
    }
  }
  return list[0];
}

// 大转盘旋转逻辑
function spinWheel() {
  if (isSpinning.value) return;
  const list = activeRecipes.value;
  if (list.length === 0) {
    alert("请先添加食谱选项！");
    return;
  }

  isSpinning.value = true;
  spinResult.value = null;
  showResultDialog.value = false;

  const winner = getWinnerRecipe();
  const winnerIndex = list.findIndex(item => item.id === winner.id);
  const total = totalWeight.value;

  let startAngle = 0;
  for (let i = 0; i < winnerIndex; i++) {
    startAngle += (Number(list[i].weight) / total) * Math.PI * 2;
  }
  const sectorAngle = (Number(winner.weight) / total) * Math.PI * 2;
  const targetAngleInSector = startAngle + sectorAngle * (0.2 + Math.random() * 0.6);

  const baseRotation = currentRotation % (Math.PI * 2);
  const extraSpins = Math.PI * 2 * (5 + Math.floor(Math.random() * 3));
  const targetRotation = currentRotation - baseRotation + extraSpins + (Math.PI * 1.5 - targetAngleInSector);

  const startRotation = currentRotation;
  const deltaRotation = targetRotation - startRotation;
  const duration = spinDuration.value;
  const startTime = Date.now();

  let lastSoundSectorIndex = -1;

  function animate() {
    const now = Date.now();
    const elapsed = now - startTime;

    if (elapsed >= duration) {
      currentRotation = targetRotation;
      drawWheel();
      
      spinResult.value = winner;
      isSpinning.value = false;
      showResultDialog.value = true;
      playClickSound();
      
      triggerConfetti();
      return;
    }

    const t = elapsed / duration;
    const easeT = 1 - Math.pow(1 - t, 3);
    currentRotation = startRotation + deltaRotation * easeT;

    drawWheel();

    const curAngleNorm = (Math.PI * 1.5 - (currentRotation % (Math.PI * 2))) % (Math.PI * 2);
    const normalizedAngle = curAngleNorm < 0 ? curAngleNorm + Math.PI * 2 : curAngleNorm;
    
    let acc = 0;
    let hitIdx = 0;
    for (let i = 0; i < list.length; i++) {
      acc += (Number(list[i].weight) / total) * Math.PI * 2;
      if (normalizedAngle <= acc) {
        hitIdx = i;
        break;
      }
    }

    if (hitIdx !== lastSoundSectorIndex) {
      playClickSound();
      lastSoundSectorIndex = hitIdx;
    }

    animationFrameId = requestAnimationFrame(animate);
  }

  animate();
}

// ------------------ 3D 魔法卡牌模式核心逻辑 ------------------
function startTarotShuffle() {
  if (isSpinning.value) return;
  const list = activeRecipes.value;
  if (list.length < 2) {
    alert("请至少配置 2 个菜品以开启魔法卡牌！");
    return;
  }

  isSpinning.value = true;
  spinResult.value = null;
  showResultDialog.value = false;
  selectedCardIndex.value = null;
  currentPreviewIndex.value = null;

  cardTimers.forEach(clearTimeout);
  cardTimers = [];

  tarotCards.value.forEach(card => {
    card.isFlipped = false;
    card.isFaded = false;
    card.isWinner = false;
  });
  cardState.value = "gathering";
  playClickSound();

  let t1 = setTimeout(() => {
    cardState.value = "shuffling";
    
    let shuffleCount = 0;
    const maxShuffles = 6;
    
    const shuffleInterval = setInterval(() => {
      shuffleStep.value = !shuffleStep.value;
      playClickSound();
      shuffleCount++;
      
      if (shuffleCount >= maxShuffles) {
        clearInterval(shuffleInterval);
        cardState.value = "spread";
        isSpinning.value = false;
      }
    }, 180);
  }, 600);

  cardTimers.push(t1);
}

// 用户选取某张卡片
function handleCardClick(idx) {
  if (isSpinning.value) return;

  // 场景 1：如果已经在 revealed 揭晓中奖卡片状态下，点击其他非 Winner 卡片进行单个预览
  if (cardState.value === "revealed") {
    // 排除中奖 Winner 卡，Winner 卡始终保持翻开展示，不可合上或当预览卡
    if (idx === selectedCardIndex.value) return;

    // 播放点击音效
    playClickSound();

    // 如果点击的卡片正是当前正在预览的那张落选卡：就将其闭合 (Toggle 关闭)
    if (currentPreviewIndex.value === idx) {
      tarotCards.value[idx].isFlipped = false;
      currentPreviewIndex.value = null;
    } else {
      // 如果此前已经有一张别的牌正在预览：将之前的预览卡合上
      if (currentPreviewIndex.value !== null) {
        const prevIdx = currentPreviewIndex.value;
        if (prevIdx !== selectedCardIndex.value && tarotCards.value[prevIdx]) {
          tarotCards.value[prevIdx].isFlipped = false;
        }
      }
      // 翻开当前点击的落选卡进行预览
      tarotCards.value[idx].isFlipped = true;
      currentPreviewIndex.value = idx;
    }
    return;
  }

  // 场景 2：第一次点击翻开 Winner 中奖卡
  if (cardState.value !== "spread") return;
  
  selectedCardIndex.value = idx;
  cardState.value = "revealed";

  const winner = getWinnerRecipe();
  spinResult.value = winner;

  tarotCards.value[idx].tempName = winner.name;
  tarotCards.value[idx].isWinner = true;
  tarotCards.value[idx].isFlipped = true;

  playClickSound();

  const canvas = confettiCanvasRef.value;
  if (canvas) {
    const point = compactCards.value?.[idx];
    const x = point?.x ?? (idx - (tarotCards.value.length - 1) / 2) * cardSpacing.value;
    triggerConfetti(canvas.clientWidth / 2 + x, canvas.clientHeight / 2 + (point?.y ?? -10));
  }

  let t2 = setTimeout(() => {
    const list = activeRecipes.value;
    const remainders = list.filter(item => item.id !== winner.id);
    remainders.sort(() => Math.random() - 0.5);

    let remIdx = 0;
    tarotCards.value.forEach((card, i) => {
      if (i !== idx) {
        // 重构：落选卡暂不自动翻面 (isFlipped = false)，但标记为 isFaded 变淡，并预填数据
        card.isFlipped = false;
        card.isFaded = true;
        
        if (remainders[remIdx]) {
          card.tempName = remainders[remIdx].name;
          remIdx++;
        } else {
          card.tempName = "精选美食";
        }
      }
    });

    let t3 = setTimeout(() => {
      showResultDialog.value = true;
    }, 500);
    cardTimers.push(t3);

  }, 650);

  cardTimers.push(t2);
}

// ------------------ Confetti 彩色粒子系统 ------------------
function triggerConfetti(startX, startY) {
  const canvas = confettiCanvasRef.value;
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const dpr = window.devicePixelRatio || 1;

  const x = startX !== undefined ? startX : (w / dpr) / 2;
  const y = startY !== undefined ? startY : (h / dpr) / 2;

  particles.value = Array.from({ length: 90 }, () => new ConfettiParticle(x, y));

  if (confettiFrameId) cancelAnimationFrame(confettiFrameId);

  function confettiLoop() {
    ctx.clearRect(0, 0, w, h);
    particles.value = particles.value.filter((p) => p.opacity > 0);

    particles.value.forEach((p) => {
      p.update();
      p.draw(ctx);
    });

    if (particles.value.length > 0) {
      confettiFrameId = requestAnimationFrame(confettiLoop);
    } else {
      ctx.clearRect(0, 0, w, h);
    }
  }

  confettiLoop();
}

// 适配 Retina 画布
function resizeCanvas() {
  const canvas = wheelCanvasRef.value;
  if (canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext("2d");
    ctx.resetTransform();
    ctx.scale(dpr, dpr);
    drawWheel();
  }

  const cc = confettiCanvasRef.value;
  if (cc) {
    const cr = cc.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    cc.width = cr.width * dpr;
    cc.height = cr.height * dpr;
    const cctx = cc.getContext("2d");
    cctx.resetTransform();
    cctx.scale(dpr, dpr);
  }
}

// 切换玩法模式
function handlePlayModeChange(mode) {
  playMode.value = mode;
  cardState.value = mode === "cards" ? "spread" : "idle";
  isSpinning.value = false;
  cardTimers.forEach(clearTimeout);
  cardTimers = [];
  initTarotCards();

  nextTick(() => {
    resizeCanvas();
    if (mode === "wheel") drawWheel();
  });
}

function handleTabChange(tab) {
  activeTab.value = tab;
  initTarotCards();
  nextTick(() => drawWheel());
}

const cardSpacing = computed(() => {
  const n = tarotCards.value.length;
  return configDocked.value
    ? (n > 12 ? 18 : (n > 8 ? 24 : (n > 6 ? 28 : 36)))
    : (n > 12 ? 30 : (n > 8 ? 38 : (n > 6 ? 46 : 56)));
});

const compactCards = computed(() => {
  const { width, height } = stageSize.value;
  const count = tarotCards.value.length;
  const docked = configDocked.value;
  const fanWidth = (count - 1) * cardSpacing.value + (docked ? 206 : 320);
  if (width >= fanWidth && height >= (docked ? 260 : 380)) return null;
  return compactFan(width, height, count, docked ? 90 : 125, docked ? 140 : 190);
});

function getCardStyle(idx) {
  const N = tarotCards.value.length;
  const card = tarotCards.value[idx];
  const isOpen = configDocked.value;
  const point = compactCards.value?.[idx];
  if (point) {
    const stacked = cardState.value === "gathering" || cardState.value === "shuffling";
    const shift = cardState.value === "shuffling" && shuffleStep.value ? (idx % 2 ? -24 : 24) : 0;
    const lifted = card.isWinner || currentPreviewIndex.value === idx;
    const angle = stacked || lifted ? 0 : point.angle;
    let x = stacked ? shift : point.x;
    let y = stacked ? 0 : point.y;
    let scale = point.scale;
    if (lifted) {
      // 翻牌会额外放大和上浮，给动画留出空间，避免盖住玩法切换和抽取按钮。
      const { width, height } = stageSize.value;
      const cardHeight = isOpen ? 140 : 190;
      scale = Math.min(scale * 1.12, (height - 10) / (cardHeight * 1.1));
      const maxX = Math.max(0, (width - (isOpen ? 90 : 125) * scale * 1.1) / 2);
      const maxY = Math.max(0, (height - cardHeight * scale * 1.1) / 2 - 4);
      x = Math.max(-maxX, Math.min(maxX, x));
      y = Math.max(-maxY, Math.min(maxY, y));
    }
    return {
      top: "50%", left: "50%",
      transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${angle}deg) scale(${scale})`,
      zIndex: lifted ? (card.isWinner ? 50 : 49) : 20 + idx,
      filter: card.isFaded && !lifted ? "grayscale(85%) brightness(92%)" : "none"
    };
  }
  
  if (cardState.value === "gathering") {
    return {
      top: "50%",
      left: "50%",
      transform: "translate(-50%, -50%) scale(0.95)",
      zIndex: 10 + idx
    };
  }

  if (cardState.value === "shuffling") {
    // 洗牌切牌动画
    let shiftVal = isOpen ? 24 : 36;
    let shift = shuffleStep.value ? (idx % 2 === 0 ? shiftVal : -shiftVal) : 0;
    return {
      top: "50%",
      left: "50%",
      transform: `translate(calc(-50% + ${shift}px), -50%) scale(0.96)`,
      zIndex: 10 + idx
    };
  }

  // idle, spread 或 revealed 状态下：平铺展开 (叠扇型)
  const offsetX = (idx - (N - 1) / 2) * cardSpacing.value;
  
  // 修正卡片下下倾凹陷的重力线，让整体重心垂直居中
  const baseArc = isOpen 
    ? (N > 12 ? 2.0 : (N > 5 ? 4 : 2)) 
    : (N > 12 ? 3.0 : (N > 5 ? 6 : 4));
  const offsetY = Math.abs(idx - (N - 1) / 2) * baseArc - (N * baseArc) / 4; 
  
  const rotateDeg = (idx - (N - 1) / 2) * (
    isOpen 
      ? (N > 12 ? 2.0 : (N > 5 ? 4 : 3.5)) 
      : (N > 12 ? 2.4 : (N > 5 ? 3 : 2.5))
  );

  // 根据卡数 N 弹性微缩尺寸比例（大屏展开侧栏优化，N=25全屏下scale由0.85放大为1.08）
  let scale = isOpen 
    ? (N > 12 ? 0.88 : (N > 8 ? 0.92 : 1.0)) 
    : (N > 12 ? 1.08 : (N > 8 ? 1.15 : 1.22));
  let transformStr = `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px)) rotate(${rotateDeg}deg) scale(${scale})`;

  if (cardState.value === "revealed") {
    if (card.isWinner) {
      // 选中卡牌放大并高高升起
      let winnerScale = isOpen 
        ? (N > 12 ? 1.10 : (N > 8 ? 1.15 : 1.28)) 
        : (N > 12 ? 1.32 : (N > 8 ? 1.38 : 1.5));
      let riseY = isOpen ? -30 : -45;
      transformStr = `translate(calc(-50% + ${offsetX}px), calc(-50% + ${riseY}px)) rotate(0deg) scale(${winnerScale})`;
    } else {
      // 根据卡数 N 弹性微缩左右避让间距
      let sideShiftVal = isOpen 
        ? (N > 12 ? 45 : (N > 8 ? 48 : 64)) 
        : (N > 12 ? 80 : (N > 8 ? 80 : 110));
      let sideShift = 0;
      if (idx < selectedCardIndex.value) {
        sideShift = -sideShiftVal;
      } else if (idx > selectedCardIndex.value) {
        sideShift = sideShiftVal;
      }
      
      const outerRotate = rotateDeg + (idx < selectedCardIndex.value ? -5 : 5);
      let loserScale = isOpen 
        ? (N > 12 ? 0.78 : (N > 8 ? 0.86 : 0.92)) 
        : (N > 12 ? 0.95 : (N > 8 ? 1.02 : 1.12));
      transformStr = `translate(calc(-50% + ${offsetX + sideShift}px), calc(-50% + ${offsetY + 5}px)) rotate(${outerRotate}deg) scale(${loserScale})`;
    }
  }

  return {
    top: "50%",
    left: "50%",
    transform: transformStr,
    zIndex: card.isWinner ? 50 : (currentPreviewIndex.value === idx ? 45 : (20 + idx)),
    filter: (card.isFaded && currentPreviewIndex.value !== idx) ? "grayscale(85%) brightness(92%)" : "none",
    transition: "all 0.6s cubic-bezier(0.25, 0.8, 0.25, 1), opacity 0.4s ease"
  };
}

// 重新抽取逻辑 (智能适配大转盘和卡牌洗牌)
function handleReSpinOrShuffle() {
  showResultDialog.value = false;
  setTimeout(() => {
    if (playMode.value === "wheel") {
      spinWheel();
    } else {
      startTarotShuffle();
    }
  }, 200);
}

const lngInput = ref("117.02");
const latInput = ref("36.67");
const isLocating = ref(false);
const isFetchingNearby = ref(false);

function loadLocationCache() {
  const cachedLng = getStorageItem("food_fate_lng");
  const cachedLat = getStorageItem("food_fate_lat");
  if (cachedLng) lngInput.value = cachedLng;
  if (cachedLat) latInput.value = cachedLat;
}

function handleLocationInput() {
  setStorageItem("food_fate_lng", lngInput.value);
  setStorageItem("food_fate_lat", latInput.value);
}

function getUserLocation() {
  if (!navigator.geolocation) {
    alert("您的浏览器不支持位置定位服务，请手动输入经纬度。");
    return;
  }
  isLocating.value = true;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      lngInput.value = String(position.coords.longitude);
      latInput.value = String(position.coords.latitude);
      setStorageItem("food_fate_lng", lngInput.value);
      setStorageItem("food_fate_lat", latInput.value);
      isLocating.value = false;
      saveStatus.value = "定位成功";
      setTimeout(() => (saveStatus.value = ""), 2000);
    },
    (error) => {
      console.error("定位失败:", error);
      alert("定位获取失败，请确认是否开启定位授权，或手动输入经纬度。");
      isLocating.value = false;
    },
    { timeout: 8000 }
  );
}

async function fetchNearbyFoodRecipes() {
  const lng = lngInput.value.trim();
  const lat = latInput.value.trim();
  if (!lng || !lat) {
    alert("经度或纬度不能为空，请输入或定位获取");
    return;
  }

  isFetchingNearby.value = true;
  saveStatus.value = "获取周边美食中...";
  try {
    const res = await getFoodRecipesNearby(props.sessionToken, lng, lat);
    if (!res.items || res.items.length === 0) {
      alert("未检索到附近 5 公里的餐饮商户，建议更换坐标再试");
      return;
    }

    dbRecipes.value = res.items.map((item, idx) => ({
      id: generateUUID(),
      name: item.name,
      weight: item.weight,
      sequence: idx
    }));

    activeTab.value = "custom";
    await saveRecipesToDb(dbRecipes.value);
    
    saveStatus.value = `成功载入附近5公里内 ${dbRecipes.value.length} 家美食商户！`;
    setTimeout(() => (saveStatus.value = ""), 3000);

    initTarotCards();
    drawWheel();
  } catch (err) {
    console.error("获取附近美食失败:", err);
    alert(err.message || "获取失败，请确保后端已配置 AMAP_KEY 并网络畅通。");
  } finally {
    isFetchingNearby.value = false;
  }
}

// 静默拉取美食（用于初始化载入，防弹窗打扰并带降级自愈）
async function fetchNearbyFoodRecipesSilently() {
  const lng = lngInput.value.trim();
  const lat = latInput.value.trim();
  if (!lng || !lat) {
    await fetchDbRecipes();
    return;
  }

  isFetchingNearby.value = true;
  saveStatus.value = "自动刷新周边美食...";
  try {
    const res = await getFoodRecipesNearby(props.sessionToken, lng, lat);
    if (!res.items || res.items.length === 0) {
      // 若附近无结果，降级读取本地食谱
      await fetchDbRecipes();
      return;
    }

    dbRecipes.value = res.items.map((item, idx) => ({
      id: generateUUID(),
      name: item.name,
      weight: item.weight,
      sequence: idx
    }));

    activeTab.value = "custom";
    await saveRecipesToDb(dbRecipes.value);
    
    saveStatus.value = "已更新附近美食";
    setTimeout(() => {
      if (saveStatus.value === "已更新附近美食") saveStatus.value = "";
    }, 2000);

    initTarotCards();
    drawWheel();
  } catch (err) {
    console.error("初始化静默拉取附近美食失败，降级加载常规自定义食谱:", err);
    await fetchDbRecipes();
  } finally {
    isFetchingNearby.value = false;
  }
}

onMounted(async () => {
  configMedia.addEventListener("change", syncConfigLayout);
  stageObserver = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    stageSize.value = { width, height };
    resizeCanvas();
  });
  stageObserver.observe(playStage.value);
  loadLocationCache(); // 载入缓存经纬度
  
  const cachedLng = getStorageItem("food_fate_lng");
  const cachedLat = getStorageItem("food_fate_lat");
  
  if (cachedLng && cachedLat) {
    // 存在定位缓存，页面载入时自动通过高德加载附近美食（利用网格缓存几乎不发真实高德网络请求）
    await fetchNearbyFoodRecipesSilently();
  } else {
    // 无定位缓存，走默认精选推荐及本地加载
    refreshRecommendedRecipes();
    await fetchDbRecipes();
  }

  window.addEventListener("resize", resizeCanvas);
  setTimeout(() => {
    resizeCanvas();
  }, 120);
});

onBeforeUnmount(() => {
  window.removeEventListener("resize", resizeCanvas);
  stageObserver?.disconnect();
  configMedia.removeEventListener("change", syncConfigLayout);
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  if (confettiFrameId) cancelAnimationFrame(confettiFrameId);
  cardTimers.forEach(clearTimeout);
  if (audioCtxRef.value) {
    audioCtxRef.value.close();
  }
});

watch(isDark, () => {
  void nextTick(drawWheel);
});
</script>

<template>
  <!-- 外层高度设为 h-full min-h-0，自适应撑满父级网格可用高度，去除空隙 -->
  <div class="food-wheel-container p-4 lg:p-6 h-full min-h-0 flex flex-col gap-6 text-slate-800">
    <div class="flex flex-col lg:flex-row gap-6 w-full h-full items-stretch relative min-h-0 flex-1">
      
      <!-- 左侧：玩法展示舱（自适应宽度与卡片高度撑满屏幕） -->
      <div 
        class="food-play flex flex-col justify-between glass-card p-6 rounded-3xl relative overflow-hidden transition-all duration-500 ease-in-out h-full min-h-0 w-full lg:flex-1"
      >
        <!-- 亮彩光晕背景 -->
        <div class="glow-orb absolute -top-24 -left-24 w-64 h-64 bg-purple-400/15 rounded-full blur-3xl pointer-events-none"></div>
        <div class="glow-orb absolute -bottom-24 -right-24 w-64 h-64 bg-blue-400/15 rounded-full blur-3xl pointer-events-none"></div>

        <!-- 顶部选择与控制区 (shrink-0) -->
        <div class="food-tools flex items-center justify-between z-10 w-full mb-4 shrink-0">
          <!-- 玩法切换胶囊 Tab -->
          <div class="tabs tabs-boxed bg-slate-200/50 p-0.5 border border-slate-350 flex gap-0.5 max-w-[200px]">
            <button 
              type="button" 
              class="btn btn-xs h-7 min-h-[28px] rounded-lg border-none px-3 font-bold flex items-center gap-1 transition-all"
              :class="playMode === 'wheel' ? 'bg-blue-600 text-white shadow-sm' : 'bg-transparent text-slate-600 hover:text-slate-900'"
              @click="handlePlayModeChange('wheel')"
            >
              <Compass :size="13" />
              <span>大转盘</span>
            </button>
            <button 
              type="button" 
              class="btn btn-xs h-7 min-h-[28px] rounded-lg border-none px-3 font-bold flex items-center gap-1 transition-all"
              :class="playMode === 'cards' ? 'bg-blue-600 text-white shadow-sm' : 'bg-transparent text-slate-600 hover:text-slate-900'"
              @click="handlePlayModeChange('cards')"
            >
              <Layers :size="13" />
              <span>魔法卡牌</span>
            </button>
          </div>

          <!-- 右侧控制器 -->
          <div class="flex min-w-0 items-center gap-2">
            <!-- 配置舱控制按钮 -->
            <button 
              type="button" 
              class="btn btn-sm btn-circle btn-ghost text-slate-500 hover:bg-slate-200/50 hover:text-slate-800"
              ref="configTrigger"
              aria-controls="food-config"
              :aria-expanded="isConfigPanelOpen"
              :aria-haspopup="wideLayout ? undefined : 'dialog'"
              :title="isConfigPanelOpen ? '收起配置舱' : '展开配置舱'"
              @click="handleToggleConfig"
            >
              <component :is="isConfigPanelOpen ? PanelRightClose : PanelRightOpen" :size="20" />
            </button>

            <!-- 声音开关 -->
            <button 
              type="button" 
              class="btn btn-sm btn-circle btn-ghost text-slate-500 hover:bg-slate-200/50 hover:text-slate-800"
              title="声音开关"
              @click="toggleMute"
            >
              <VolumeX v-if="isMuted" :size="20" />
              <Volume2 v-else :size="20" />
            </button>
          </div>
        </div>

        <!-- 核心内容区域：flex-1 h-full，让转盘和卡牌有足够的垂直拉伸空间 -->
        <div ref="playStage" class="food-stage flex-1 flex items-center justify-center relative py-2 min-h-0 z-10 w-full h-full">
          
          <!-- 彩色纸屑 Canvas -->
          <canvas 
            ref="confettiCanvasRef" 
            class="absolute inset-0 w-full h-full pointer-events-none z-30"
          ></canvas>

          <!-- 玩法 1：经典大转盘 -->
          <div 
            v-show="playMode === 'wheel'"
            class="food-disc relative flex items-center justify-center"
            :class="{ 'is-docked': configDocked }"
          >
            <canvas 
              ref="wheelCanvasRef" 
              class="w-full h-full cursor-pointer transition-transform duration-100 select-none"
              style="aspect-ratio: 1/1;"
              @click="spinWheel"
            ></canvas>

            <!-- 指针 -->
            <div class="absolute top-[-10px] left-1/2 transform -translate-x-1/2 z-20 pointer-events-none">
              <svg width="24" height="28" viewBox="0 0 24 28" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 0L24 20H0L12 0Z" fill="url(#pointer-grad)" />
                <path d="M12 2L22 19H2L12 2Z" fill="#FFFFFF" opacity="0.45" />
                <defs>
                  <linearGradient id="pointer-grad" x1="12" y1="0" x2="12" y2="28" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#FF5E62" />
                    <stop offset="100%" stop-color="#FF9966" />
                  </linearGradient>
                </defs>
              </svg>
            </div>

            <!-- GO 按钮事件层 -->
            <button 
              type="button" 
              class="absolute w-[80px] h-[80px] rounded-full cursor-pointer z-40 border-none bg-transparent opacity-0"
              aria-label="开始大转盘"
              @click="spinWheel"
            ></button>
          </div>

          <!-- 玩法 2：3D 魔法卡牌 (h-full w-full 彻底撑满，通过 top: 50% left: 50% 实现完美垂直水平居中) -->
          <div 
            v-if="playMode === 'cards'" 
            :class="{ 'is-compact': compactCards }"
            class="cards-stage w-full h-full relative transition-all duration-500 overflow-visible flex-1 min-h-0"
          >
            <button
              v-for="(card, idx) in tarotCards"
              :key="card.id || idx"
              type="button"
              :aria-label="card.isFlipped ? '第 ' + (idx + 1) + ' 张卡牌，' + card.tempName : '第 ' + (idx + 1) + ' 张卡牌'"
              :aria-disabled="isSpinning"
              class="magic-card-wrapper transition-all duration-500"
              :class="[
                configDocked ? 'w-[90px] h-[140px]' : 'w-[125px] h-[190px]',
                { 'is-winner-active': card.isWinner && cardState === 'revealed' }
              ]"
              :style="getCardStyle(idx)"
              @click="handleCardClick(idx)"
            >
              <div class="card-inner" :class="{ 'is-flipped': card.isFlipped }">
                
                <!-- 卡牌背面 (精美塔罗风设计：双线内框、星芒四角、对角虚线、金色符章) -->
                <div class="card-back flex items-center justify-center p-2.5 select-none relative overflow-hidden">
                  <!-- 背景星象几何连线 -->
                  <div class="absolute inset-4 border border-dashed border-blue-500/10 rotate-45 pointer-events-none"></div>
                  <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div class="w-[85%] h-[85%] border border-amber-500/20 rounded-lg relative">
                      <div class="absolute inset-1.5 border border-dashed border-amber-500/15 rounded-md"></div>
                      <span class="absolute top-0.5 left-0.5 text-[8px] text-amber-500/50 leading-none">✦</span>
                      <span class="absolute top-0.5 right-0.5 text-[8px] text-amber-500/50 leading-none">✦</span>
                      <span class="absolute bottom-0.5 left-0.5 text-[8px] text-amber-500/50 leading-none">✦</span>
                      <span class="absolute bottom-0.5 right-0.5 text-[8px] text-amber-500/50 leading-none">✦</span>
                    </div>
                  </div>

                  <!-- 中心发光美食魔法图章 -->
                  <div class="flex flex-col items-center justify-center z-10 relative">
                    <div 
                      class="rounded-full bg-gradient-to-br from-amber-50 to-white flex items-center justify-center text-amber-500 mb-2 border border-dashed border-amber-300 shadow-md relative card-back-sigil"
                      :class="configDocked ? 'w-10 h-10' : 'w-14 h-14'"
                    >
                      <div class="absolute inset-0.5 rounded-full border border-amber-200/50 bg-amber-500/5 flex items-center justify-center">
                        <Utensils :size="configDocked ? 15 : 20" class="text-amber-500/90" />
                      </div>
                      <span class="absolute top-[-2px] right-[-2px] text-[7px] text-amber-500 animate-pulse">✦</span>
                      <span class="absolute bottom-[-2px] left-[-2px] text-[7px] text-amber-500 animate-pulse">✦</span>
                    </div>
                    <div class="text-center">
                      <div 
                        class="font-black uppercase tracking-[0.2em] text-slate-700 leading-none mb-1"
                        :class="configDocked ? 'text-[7.5px]' : 'text-[9.5px]'"
                      >
                        MA'S TAROT
                      </div>
                      <div 
                        class="text-amber-600/70 font-semibold tracking-wider"
                        :class="configDocked ? 'text-[6px]' : 'text-[7.5px]'"
                      >
                        - FOOD FATE -
                      </div>
                    </div>
                  </div>
                </div>

                <!-- 卡牌正面 -->
                <div class="card-front flex flex-col items-center justify-center p-2 text-center select-none">
                  <div 
                    class="text-amber-600 font-black tracking-wider flex items-center gap-0.5 mb-1.5 bg-amber-50 px-1.5 py-0.5 rounded-full border border-amber-250/20 shrink-0"
                    :class="configDocked ? 'text-[7.5px]' : 'text-[9px]'"
                  >
                    <Sparkles :size="configDocked ? 8 : 10" />
                    <span>LUNCH</span>
                  </div>
                  <div 
                    class="font-bold text-slate-700 leading-snug break-all line-clamp-3 w-full px-0.5"
                    :class="configDocked ? 'text-xs' : 'text-sm'"
                  >
                    {{ card.tempName }}
                  </div>
                </div>

              </div>
            </button>
          </div>

        </div>

        <!-- 底部快捷指引 / 控制按钮 (高度恒定为 100px 防止高度突变挤压上方卡牌或转盘舞台) -->
        <div class="food-actions text-center mt-2 shrink-0 z-10 w-full flex flex-col items-center justify-center h-[100px] min-h-[100px] max-h-[100px] overflow-visible">
          <!-- 1. 中奖结果看板 (替代原遮罩弹窗) -->
          <div 
            v-if="showResultDialog" 
            class="w-full max-w-[340px] px-4 py-2 rounded-2xl glass-card border border-amber-200/40 shadow-lg flex flex-col items-center gap-0.5 animate-fade-in-up"
          >
            <div class="flex items-center gap-1.5">
              <Award :size="14" class="text-amber-500 animate-bounce" />
              <span class="text-slate-500 text-[10px] font-bold">
                今日推荐: {{ ((spinResult?.weight / totalWeight) * 100).toFixed(1) }}% 中奖率
              </span>
            </div>
            <div class="text-[16px] font-black text-slate-800 tracking-wide leading-tight my-0.5 truncate w-full text-center">
              {{ spinResult?.name }}
            </div>
            
            <div class="flex items-center gap-3 mt-1.5 w-full">
              <button 
                type="button" 
                class="btn btn-outline btn-xs flex-1 rounded-lg h-7 min-h-[28px] border-slate-300 text-slate-600 hover:bg-slate-50 hover:text-slate-800"
                :disabled="isSpinning"
                @click="handleReSpinOrShuffle"
              >
                重新抽取
              </button>
              <button 
                type="button" 
                class="btn btn-primary btn-xs flex-1 rounded-lg text-primary-content h-7 min-h-[28px] shadow-sm shadow-blue-500/10"
                @click="showResultDialog = false"
              >
                愉快决定！
              </button>
            </div>
          </div>

          <!-- 2. 普通交互与指引 -->
          <template v-else>
            <div v-if="playMode === 'wheel'" class="flex flex-col items-center gap-1">
              <p class="text-xs text-slate-500 font-medium">
                点击转盘或中心 <span class="text-blue-600 font-bold">GO</span> 开始随机挑选美味
              </p>
              <p v-if="isSpinning" class="text-[11px] text-blue-600 font-bold animate-pulse">
                大转盘飞速旋转中...
              </p>
            </div>
            <div v-else class="flex flex-col items-center gap-1.5">
              <button 
                type="button" 
                class="btn btn-primary btn-sm rounded-xl text-primary-content px-6 font-bold shadow-md shadow-blue-500/10"
                :disabled="isSpinning"
                @click="startTarotShuffle"
              >
                <span>洗牌命运之卡</span>
              </button>
              <p class="text-[11px] text-slate-400 font-bold leading-none">
                <span v-if="cardState === 'idle'">点击上方按钮开始洗牌</span>
                <span v-else-if="cardState === 'gathering' || cardState === 'shuffling'" class="text-blue-600">魔法洗牌中...</span>
                <span v-else-if="cardState === 'spread'" class="text-blue-600 animate-pulse">洗牌完毕！请点击抽取任意卡牌</span>
                <span v-else class="text-slate-500">已翻牌</span>
              </p>
            </div>
          </template>
        </div>
      </div>

      <component
        :is="wideLayout ? 'aside' : 'dialog'"
        v-if="isConfigPanelOpen"
        id="food-config"
        ref="configPanel"
        aria-labelledby="food-config-title"
        :class="{ 'is-sync-error': saveStatus === recipeSyncError }"
        class="food-config glass-card flex-col rounded-3xl min-h-0 p-6"
        @cancel.prevent="handleToggleConfig"
      >
        
        <!-- 头部 (shrink-0) -->
        <div class="food-config-header flex items-center justify-between mb-4 shrink-0">
          <div class="flex items-center gap-2">
            <h2 id="food-config-title" class="text-xl font-bold tracking-wide flex items-center gap-2 text-slate-800">
              <Sparkles class="text-amber-500" :size="22" />
              <span>食谱配置舱</span>
            </h2>
            <span
              class="min-w-0 truncate text-xs font-bold text-emerald-600 transition-opacity duration-300"
              :class="saveStatus ? 'opacity-100' : 'invisible opacity-0'"
              role="status"
              aria-live="polite"
            >
              {{ saveStatus || "同步状态" }}
            </span>
          </div>
          <!-- 小屏下的收起按钮 -->
          <button 
            type="button" 
            class="btn btn-sm btn-circle btn-ghost text-slate-500 hover:bg-slate-200/50 hover:text-slate-800 lg:hidden"
            title="收起配置舱"
            @click="handleToggleConfig"
          >
            <PanelRightClose :size="20" />
          </button>
        </div>

        <!-- 模式切换 Tabs (shrink-0) -->
        <div class="tabs tabs-boxed bg-slate-100/80 p-1 mb-4 border border-slate-200/40 shrink-0">
          <button 
            type="button" 
            class="tab flex-1 text-sm font-semibold rounded-lg"
            :class="activeTab === 'recommended' ? 'tab-active bg-blue-600 text-white shadow-md' : 'text-slate-600 hover:text-slate-900'"
            @click="handleTabChange('recommended')"
          >
            推荐食谱
          </button>
          <button 
            type="button" 
            class="tab flex-1 text-sm font-semibold rounded-lg"
            :class="activeTab === 'custom' ? 'tab-active bg-blue-600 text-white shadow-md' : 'text-slate-600 hover:text-slate-900'"
            @click="handleTabChange('custom')"
          >
            自定义食谱
          </button>
        </div>

        <!-- 中部动态自适应区域 -->
        <div class="food-options flex-1 min-h-0 flex flex-col gap-4">
          
          <!-- 推荐模式说明 -->
          <div v-if="activeTab === 'recommended'" class="bg-blue-50/50 border border-blue-100 rounded-2xl p-4 text-xs leading-relaxed text-blue-800 shrink-0">
            精选当下最热门的外卖餐品组合，适合没有特定要求的你。此模式为只读，如需自定义，请切换至“自定义食谱”进行修改。
          </div>

          <!-- 自定义模式下添加输入框 -->
          <div v-if="activeTab === 'custom'" class="flex flex-col gap-3 p-4 bg-slate-50/50 border border-slate-150 rounded-2xl shrink-0">
            <div class="text-xs font-bold text-slate-600">添加新外卖/菜品</div>
            <div class="flex flex-col md:flex-row gap-3">
              <input 
                v-model="newRecipeName"
                type="text" 
                placeholder="例如：小笼包、盖浇饭" 
                class="input input-bordered bg-white border-slate-200 flex-1 text-sm text-slate-800 h-9 focus:border-blue-500 focus:outline-none"
                @keyup.enter="addRecipe"
              />
              <div class="flex items-center gap-2 px-1">
                <span class="text-xs text-slate-500 whitespace-nowrap font-medium">权重:</span>
                <input 
                  v-model.number="newRecipeWeight"
                  type="range" 
                  min="1" 
                  max="10" 
                  class="range range-xs range-primary w-[90px]" 
                />
                <span class="text-xs text-blue-600 font-bold w-4 text-center">{{ newRecipeWeight }}</span>
              </div>
              <button 
                type="button" 
                class="btn btn-primary btn-sm flex items-center gap-1 text-primary-content h-9 min-h-[36px] px-4 shadow-md shadow-blue-500/10"
                @click="addRecipe"
              >
                <Plus :size="16" />
                <span>新增</span>
              </button>
            </div>
          </div>

          <!-- 食谱列表 (数据多时在分配的高度内产生滚动) -->
          <div class="flex-1 min-h-0 overflow-y-auto pr-1 scrollbar-thin">
            <div v-if="currentRecipes.length === 0" class="text-center py-10 text-slate-400 text-sm">
              列表空空如也，请先添加菜品
            </div>
            
            <div v-else class="flex flex-col gap-2">
              <div 
                v-for="(item, idx) in currentRecipes" 
                :key="item.id || idx" 
                :class="{ 'editable-recipe': activeTab === 'custom' }"
                class="flex items-center justify-between p-3 rounded-xl bg-white/80 border border-slate-100 hover:border-slate-200/80 hover:bg-white transition shadow-sm"
              >
                <div class="flex items-center gap-3 min-w-0 flex-1">
                  <span class="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-xs text-slate-500 font-bold shrink-0">
                    {{ idx + 1 }}
                  </span>
                  <input 
                    v-if="activeTab === 'custom'"
                    v-model="item.name"
                    type="text"
                    maxlength="20"
                    placeholder="输入菜品名称"
                    class="text-sm font-semibold text-slate-700 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-blue-500 focus:bg-slate-50/50 focus:px-1 rounded focus:outline-none w-full transition-all py-0.5"
                    @change="handleNameChange(item)"
                  />
                  <span v-else class="text-sm font-semibold text-slate-700 truncate pr-2">{{ item.name }}</span>
                </div>

                <div class="flex items-center gap-4 shrink-0">
                  <!-- 权重展示 -->
                  <div class="flex items-center gap-2">
                    <span class="text-[11px] text-slate-400">权重:</span>
                    <input 
                      v-if="activeTab === 'custom'"
                      v-model.number="item.weight"
                      type="range" 
                      min="1" 
                      max="10" 
                      class="range range-xs range-info w-[70px] md:w-[90px]"
                      @change="handleWeightChange"
                    />
                    <span class="text-xs font-bold w-4 text-center" :class="item.weight > 6 ? 'text-amber-600' : 'text-slate-600'">
                      {{ item.weight }}
                    </span>
                  </div>

                  <!-- 删除 -->
                  <button 
                    v-if="activeTab === 'custom'"
                    type="button"
                    class="btn btn-square btn-xs btn-ghost text-red-500 hover:bg-red-50 hover:text-red-600"
                    title="删除"
                    @click="deleteRecipe(item.id)"
                  >
                    <Trash2 :size="14" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 底部一键控制 (shrink-0) -->
        <div v-if="activeTab === 'custom'" class="flex items-center gap-4 mt-4 pt-4 border-t border-slate-100 shrink-0">
          <button 
            type="button"
            class="btn btn-outline btn-sm border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-800 flex-1 flex items-center justify-center gap-1.5 h-9 min-h-[36px]"
            @click="loadDefaultPreset"
          >
            <RotateCcw :size="14" />
            <span>重置推荐</span>
          </button>
          <button 
            type="button"
            class="btn btn-outline btn-sm border-red-100 text-red-600 hover:bg-red-50 hover:border-red-200 hover:text-red-700 flex-1 flex items-center justify-center gap-1.5 h-9 min-h-[36px]"
            @click="clearAllCustom"
          >
            <Trash2 :size="14" />
            <span>清空全部</span>
          </button>
        </div>

        <!-- 周边美食检索面板 (高德5公里POI代理) (shrink-0) -->
        <div class="food-nearby mt-4 pt-4 border-t border-slate-100 shrink-0 flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-slate-700 flex items-center gap-1">
              <Compass :size="14" class="text-blue-500 animate-spin-slow" />
              <span>周边 5 公里美食检索</span>
            </span>
            <span
              class="ml-2 max-w-[45%] truncate text-right text-[10px] font-semibold text-blue-600"
              :class="saveStatus ? 'opacity-100' : 'invisible opacity-0'"
              role="status"
              aria-live="polite"
            >{{ saveStatus || "同步状态" }}</span>
          </div>
          
          <div class="flex items-center gap-2">
            <!-- 经度 -->
            <div class="flex-1 flex items-center gap-1 bg-slate-50 border border-slate-200/60 rounded-xl px-2.5 py-1">
              <span class="text-[10px] font-bold text-slate-400 select-none">经</span>
              <input 
                type="text" 
                v-model="lngInput"
                placeholder="117.024983"
                class="w-full bg-transparent border-none outline-none text-xs text-slate-700 font-semibold placeholder-slate-300"
                @input="handleLocationInput"
              />
            </div>
            
            <!-- 纬度 -->
            <div class="flex-1 flex items-center gap-1 bg-slate-50 border border-slate-200/60 rounded-xl px-2.5 py-1">
              <span class="text-[10px] font-bold text-slate-400 select-none">纬</span>
              <input 
                type="text" 
                v-model="latInput"
                placeholder="36.671842"
                class="w-full bg-transparent border-none outline-none text-xs text-slate-700 font-semibold placeholder-slate-300"
                @input="handleLocationInput"
              />
            </div>

            <!-- GPS 定位按钮 -->
            <button 
              type="button"
              class="btn btn-square btn-sm rounded-xl bg-slate-100 hover:bg-slate-200/70 border-none text-slate-600 flex items-center justify-center shrink-0 w-8 h-8"
              title="获取GPS当前定位"
              :disabled="isLocating"
              @click="getUserLocation"
            >
              <MapPin :size="15" :class="{ 'animate-bounce text-blue-500': isLocating }" />
            </button>
          </div>

          <!-- 检索美食按钮 -->
          <button 
            type="button"
            class="btn btn-primary btn-sm rounded-xl text-primary-content font-bold w-full h-8 min-h-[32px] flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/10"
            :disabled="isFetchingNearby || isSpinning"
            @click="fetchNearbyFoodRecipes"
          >
            <Search :size="14" v-if="!isFetchingNearby" />
            <span v-else class="loading loading-spinner loading-xs"></span>
            <span>获取附近 5 公里美食 (25项)</span>
          </button>
        </div>
      </component>
    </div>

    <!-- 中奖结果已转移至底部操作面板直接内联展示，此遮罩弹窗已去除 -->
  </div>
</template>

<style scoped>
/* 高透磨砂玻璃卡片 */
.glass-card {
  background: rgba(255, 255, 255, 0.7);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.6);
  box-shadow: 
    0 10px 30px -5px rgba(100, 116, 139, 0.08), 
    0 1px 3px 0 rgba(100, 116, 139, 0.03);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.glass-card:hover {
  background: rgba(255, 255, 255, 0.8);
  border-color: rgba(255, 255, 255, 0.8);
  box-shadow: 
    0 20px 40px -10px rgba(100, 116, 139, 0.12), 
    0 1px 3px 0 rgba(100, 116, 139, 0.05);
}

/* 柔和浮动光晕 */
.glow-orb {
  animation: floatOrb 12s ease-in-out infinite alternate;
}

@keyframes floatOrb {
  0% {
    transform: translate(0, 0) scale(1);
  }
  100% {
    transform: translate(20px, 15px) scale(1.15);
  }
}

/* 滑块微调 */
input[type="range"] {
  accent-color: #2563eb;
}

/* ---------------- 3D 魔法卡牌模式专有样式 ---------------- */
.food-stage { container-type: size; }
.food-disc {
  width: min(420px, 100cqw, 100cqh);
  aspect-ratio: 1;
}
.food-disc.is-docked { max-width: 360px; }
.food-config {
  display: flex;
  flex: none;
  width: 380px;
  overflow: auto;
  overscroll-behavior: contain;
}
.food-config input,
.food-nearby .flex-1 { min-width: 0; }
.food-config-header h2 { flex-shrink: 0; }
.food-config.is-sync-error [role="status"] { color: #be123c; }
:global(html.dark .food-config.is-sync-error [role="status"]) { color: #fda4af; }
.food-config-header > div { min-width: 0; }
.food-options { min-height: 260px; }
dialog.food-config {
  position: fixed;
  inset: 0;
  width: min(480px, calc(100vw - 16px));
  height: min(760px, calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));
  max-height: none;
  max-width: none;
  margin: auto;
  padding: 16px;
  color: inherit;
  background: #fff;
}
dialog.food-config::backdrop { background: rgb(15 23 42 / 48%); }
dialog .food-config-header {
  position: sticky;
  top: -16px;
  z-index: 2;
  padding-block: 8px;
  margin: -8px 0 8px;
  background: inherit;
}
dialog .food-config-header > div { flex: 1; }
dialog .food-config-header > button { flex: none; }

@media (max-width: 1023px) {
  .food-wheel-container { padding: 0; }
  .food-play { padding: 14px; }
  .food-tools { margin-bottom: 6px; }
  .food-tools .tab { padding-inline: 8px; white-space: nowrap; }
  .food-tools > :last-child { gap: 2px; }
  .food-actions { min-height: 114px; }
  .food-config .tabs .tab { padding-inline: 4px; }
  .food-config input[type="text"] { min-height: 36px; }
  .food-options { min-height: 350px; }
}
@media (max-width: 420px) {
  .editable-recipe {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    padding-block: 4px;
  }
  .editable-recipe > :last-child { display: contents; }
  .editable-recipe > :last-child > div { padding-left: 36px; }
  .editable-recipe > :last-child > button { grid-area: 1 / 2 / 3; }
}
@media (max-width: 360px) {
  .food-play { padding: 10px; }
  .food-tools .tab { padding-inline: 5px; }
  .food-tools .tab svg { display: none; }
  dialog.food-config { padding-inline: 10px; }
  .food-config-header h2 { font-size: 16px; }
  .food-config-header h2 svg { display: none; }
  .food-config .btn { padding-inline: 6px; }
}
@media (max-height: 500px) and (min-width: 540px) {
  .food-play {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 174px;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 6px;
    padding-block: 6px;
  }
  .food-tools { grid-column: 1 / -1; margin: 0; }
  .food-actions { align-self: center; margin: 0; }
  .food-actions .glass-card { padding-inline: 6px; }
  .food-actions .glass-card button { padding-inline: 4px; }
}

.cards-stage {
  perspective: 1000px;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  overflow: visible;
}

.magic-card-wrapper:focus-visible {
  z-index: 60 !important;
  outline: none;
}
.magic-card-wrapper:focus-visible .card-inner {
  outline: 3px solid var(--mobile-accent, #2563eb);
  outline-offset: 3px;
}
.magic-card-wrapper {
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: transparent;
  position: absolute;
  /* 删去固定 top: 50%，统一通过内联样式 getCardStyle 返回 top: 50% left: 50% 配合 translate 保证绝对定位居中 */
  transform-style: preserve-3d;
  cursor: pointer;
  transition: transform 0.6s cubic-bezier(0.25, 0.8, 0.25, 1), left 0.6s cubic-bezier(0.25, 0.8, 0.25, 1), top 0.6s cubic-bezier(0.25, 0.8, 0.25, 1), width 0.5s ease, height 0.5s ease, opacity 0.4s ease;
}

.card-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition: transform 0.6s cubic-bezier(0.25, 0.8, 0.25, 1), box-shadow 0.4s ease;
  border-radius: 12px;
  box-shadow: 
    0 12px 30px -10px rgba(0, 0, 0, 0.22), 
    0 6px 12px -6px rgba(0, 0, 0, 0.18),
    0 0 1px 0px rgba(0, 0, 0, 0.15);
}

.magic-card-wrapper:hover .card-inner {
  transform: translateY(-12px) scale(1.05);
  box-shadow: 
    0 16px 32px -8px rgba(59, 130, 246, 0.3), 
    0 0 20px 2px rgba(139, 92, 246, 0.25),
    inset 0 0 12px rgba(255, 255, 255, 0.8);
}

.card-inner.is-flipped {
  transform: rotateY(180deg);
}

.magic-card-wrapper:hover .card-inner.is-flipped {
  transform: rotateY(180deg) translateY(-12px) scale(1.05);
  box-shadow: 
    0 16px 32px -8px rgba(59, 130, 246, 0.3), 
    0 0 20px 2px rgba(139, 92, 246, 0.25),
    inset 0 0 12px rgba(255, 255, 255, 0.8);
}

.card-front, .card-back {
  position: absolute;
  width: 100%;
  height: 100%;
  backface-visibility: hidden;
  border-radius: 12px;
  border: 1.5px solid transparent;
  box-sizing: border-box;
  overflow: hidden; /* 让全息折光扫光裁剪在卡牌内 */
}

/* 全息折光扫光（Shimmer Sweep） */
.card-front::after, .card-back::after {
  content: "";
  position: absolute;
  top: -150%;
  left: -150%;
  width: 300%;
  height: 300%;
  background: linear-gradient(
    105deg,
    transparent 45%,
    rgba(255, 255, 255, 0.3) 50%,
    rgba(255, 255, 255, 0.5) 52%,
    rgba(255, 255, 255, 0.3) 54%,
    transparent 59%
  );
  transform: rotate(0deg);
  pointer-events: none;
  z-index: 5;
}

.magic-card-wrapper:hover .card-front::after,
.magic-card-wrapper:hover .card-back::after {
  top: 150%;
  left: 150%;
  transition: all 1.2s cubic-bezier(0.19, 1, 0.22, 1);
}

/* 塔罗卡牌背面 */
.card-back {
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(10px);
  background-image: 
    radial-gradient(circle at 100% 100%, rgba(245, 158, 11, 0.12) 0%, transparent 40%),
    radial-gradient(circle at 0% 0%, rgba(59, 130, 246, 0.1) 0%, transparent 40%),
    linear-gradient(135deg, rgba(255, 255, 255, 0.95) 0%, rgba(240, 244, 248, 0.95) 100%);
  color: #334155;
  border: 1.5px solid rgba(217, 119, 6, 0.38); /* 魔法琥珀金边框，完美呼应金色法阵 */
  box-shadow: 
    inset 0 0 25px rgba(245, 158, 11, 0.08),
    0 6px 16px -4px rgba(100, 116, 139, 0.15);
}

/* 塔罗卡牌正面 */
.card-front {
  background: rgba(255, 255, 255, 0.98);
  transform: rotateY(180deg);
  background-image: linear-gradient(135deg, #ffffff 0%, #f8fafc 100%);
  color: #1e293b;
  border: 1.5px solid rgba(99, 102, 241, 0.42); /* 科技极光蓝紫线边框，渲染翻牌效果 */
  box-shadow: inset 0 0 8px rgba(255, 255, 255, 0.9);
}

/* 卡背勺叉法阵旋转 */
.card-back-sigil {
  transition: transform 0.8s cubic-bezier(0.25, 0.8, 0.25, 1);
}

.magic-card-wrapper:hover .card-back-sigil {
  transform: rotate(360deg);
}

/* 被抽中的 Winner 卡牌金色命运之光与呼吸飘浮动效 */
.magic-card-wrapper.is-winner-active .card-inner,
.magic-card-wrapper.is-winner-active:hover .card-inner {
  animation: winnerPulse 2s infinite ease-in-out !important;
  border-color: rgba(245, 158, 11, 0.8) !important;
}

.cards-stage.is-compact {
  --winner-start: -2px;
  --winner-peak: -6px;
}

@keyframes winnerPulse {
  0%, 100% {
    transform: rotateY(180deg) translateY(var(--winner-start, -20px)) scale(1.08);
    box-shadow: 
      0 12px 28px -4px rgba(245, 158, 11, 0.35), 
      0 0 20px 4px rgba(245, 158, 11, 0.3),
      inset 0 0 12px rgba(255, 255, 255, 0.8);
  }
  50% {
    transform: rotateY(180deg) translateY(var(--winner-peak, -28px)) scale(1.1);
    box-shadow: 
      0 20px 36px -2px rgba(245, 158, 11, 0.55), 
      0 0 35px 12px rgba(245, 158, 11, 0.5),
      inset 0 0 20px rgba(255, 255, 255, 0.95);
  }
}

/* 结果控制面板优雅入场动画 */
@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.animate-fade-in-up {
  animation: fadeInUp 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

/* 罗盘慢速自转动画 */
.animate-spin-slow {
  animation: spinSlow 15s linear infinite;
}

@keyframes spinSlow {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
