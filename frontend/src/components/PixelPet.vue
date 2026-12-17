<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import ClassicPetSprite from "./ClassicPetSprite.vue";
import {CLASSIC_PETS} from "../utils/petClassicCompanions.js";
import { getScopedStorageItem, setScopedStorageItem } from "../utils/userStorage.js";

const emit = defineEmits(["update:pet", "cycle"]);

const props = defineProps({
  storageScope: {
    type: String,
    default: "anonymous"
  },
  showSelector: {
    type: Boolean,
    default: false
  }
});

const petX = ref(18);
const pose = ref("side-right");
const action = ref("idle");
const isBlinking = ref(false);
let moveTimerId = 0;
let actionTimerId = 0;
let blinkTimerId = 0;

const petY = ref(13);
const petType = ref(getScopedStorageItem("ma_selected_pet", props.storageScope) || "pony");

// 💬 宠物气泡逻辑
const yard = ref(null);
const mover = ref(null);
const bubble = ref(null);
const petBubbleText = ref("");
let bubbleFrame = 0;
let bubbleHideTimerId = 0;
let idleBubbleTimerId = 0;

// 拖拽相关状态与变量
const isDragging = ref(false);
let startDragX = 0;
let startDragY = 0;
let startPetX = 0;
let startPetY = 0;
let dragStartTime = 0;
let hasDragged = false;

// 💻 通用闲置台词 (所有宠物都可以随机说)
const COMMON_IDLE_PHRASES = [
  "写代码虽好，别忘了喝水哦！🥛",
  "It works on my machine... 💻",
  "There is no place like 127.0.0.1 🏠",
  "烫烫烫，锟斤拷！🔥",
  "逻辑没错，那就是编译器的锅！🤖",
  "Bug 只是没有被发现的特性～🐛",
  "写代码2分钟，调试两小时。⏰",
  "等我睡醒了，代码就自己写完了。💤",
  "世界上有10种人：懂二进制的和不懂的。🔢",
  "键盘敲烂，月薪减半；代码写对，老板流泪。💸",
  "一杯茶，一包烟，一个 Bug 调一天。🚬",
  "我不是在写 Bug，我是在创造未来的历史性更新。⏳",
  "听说多喝水可以稀释代码里的 Bug 哟！💧",
  "如果生活有 Debug 模式该多好。🛠️",
  "今天的需求，明天就会被砍掉吧？🥱",
  "只要我不去重构它，那段山顶上的代码就能一直稳定运行下去。🏔️",
  "前端变化太快了，今天学了 Vite，明天是不是又要去学新的了？🧪",
  "别慌！这只是一次未定义行为在界面上的艺术性展现。🎨",
  "其实 Bug 也是代码的一部分，不写 Bug 怎么体现我们调试修 Bug 的社会价值？💸",
  "正在试图用量子力学解释为什么这个报错在重启之后突然自己好了... 🌌",
  "你的键盘已经敲击了非常多次，该去伸个懒腰，喝杯咖啡歇会啦！☕",
  "代码如诗？不，本宠觉得你的代码更像是一个缠成一团的高深毛线球。🧶",
  "程序员不需要对象，因为我们每天都在和无数个 Object 打交道。💻",
  "又到了快乐的摸鱼时间，让本宠看看是谁在假装敲键盘？👀"
];

// 🦄🐱🦖 宠物专属闲置台词
const PET_IDLE_PHRASES = {
  pony: [
    "今天的代码写完了吗？🦄",
    "作为神奇小马，我命令你的代码一次编译通过！🦄",
    "小马抖抖毛，今天 Bug 全赶跑！✨",
    "神奇小马踏空行，今晚下班一定行！🦄",
    "听说程序员和神奇小马最般配了。🦄",
    "你看我头上的角，像不像你还没解开的 Bug？🦄",
    "嗒嗒嗒... 正在用蹄子帮你重构代码。🐾",
    "神奇小马踏祥云，今天 PR 秒 Merge！🦄",
    "角上的彩虹光芒已经校准完毕，这就帮你自动扫描代码漏洞！✨",
    "小马的彩虹魔法提示：别在周五下午发布生产环境，会变倒霉的！🌈",
    "正在用魔法将你的代码转化为 Rust... 转换失败，因为没有内存安全。🦄",
    "听说只要把我的照片当头像，你的服务器就永远不会 Down 机！💻",
    "魔法能量充盈！需要本马给你施展一个“免调 Bug 结界”吗？🧙‍♂️"
  ],
  cat: [
    "听说多摸摸我，今天就不会有 Bug 🐱",
    "本猫正在用代码统治世界，喵~ 🐱",
    "呼噜呼噜... 你的代码写得很香嘛 🐱",
    "喵~ 铲屎的，你已经写了三个小时代码了，快站起来！🐾",
    "今天的天气，很适合躲在你的键盘上睡觉呢。🐱",
    "看本猫的眼神，你是不是又把分号写成中文的了？🐱",
    "喵呜，代码写不出来可以求求我，我或许能帮你踩踩键盘。🐾",
    "本猫觉得你刚刚写的那个 if-else 可以用多态或工厂模式重构，喵~ 🐱",
    "摸鱼时间到！本猫命令你现在把手拿开，腾出键盘让我躺着！🐾",
    "喵~ 刚才那行代码写得很有本猫的风范——极其高傲且不听使唤。🐱",
    "铲屎的，你写 Bug 的速度，都快赶上本猫在客厅拆家的速度了！🐾",
    "呼噜呼噜... 闻到了 CPU 散发出的热乎乎香气，是极好的取暖点。🐱",
    "九条命的本猫，愿意分你一条命去应付这堆棘手的报错，拿去吧！🐾"
  ],
  dino: [
    "站起来拉伸一下，小心腰椎，别像我一样长得像只大恐龙 🦖",
    "腰杆挺直！摸摸自己的脊椎还在不在～🦖",
    "嗷呜~ 恐龙也是要按时下班的！🦖",
    "我的胳膊很短，但我的代码很长！🦖",
    "嗷呜！听说没有一个 Bug 能逃过霸王龙的吞噬！🦖",
    "别看我大，其实我非常讨厌 NullPointerException！🦖",
    "逻辑没错，运行报错，一定是白垩纪的磁场干扰.🪐",
    "嗷呜！听说把变量名全部命名为 dino，运行速度能提升 30% 🦖",
    "虽然我的短胳膊碰不到键盘，但我可以用恐龙咆哮震慑编译器！🦖",
    "吼！你是不是又把本地配置 commit 到 master 分支了？恐龙正盯着你！🦖",
    "别看我是白垩纪的古董，我也能看出你的内存泄漏已经好几兆了！🦕",
    "脊椎警告！再低头驼背，我就要用尾巴横扫你的桌子了！🦖",
    "嗷呜！白垩纪从来没有加班，我们都是日出而作，日落而睡的！🦖"
  ],
  dog: [
    "汪汪！今天也是元气满满的一天汪！🐾",
    "你在写什么极客代码？能扔出去让我叼回来吗？🐾",
    "嗅嗅... 闻到了香喷喷的 Bug 气味汪！🐶",
    "不要一直坐着，快带我出去散步汪！🐾",
    "汪！程序员最好的朋友是神奇小狗汪！🐶",
    "今天所有的代码都能一次编译成功！我说的！汪汪！🐕",
    "尾巴摇断！今晚下班一定能早点吃肉骨头！🦴",
    "汪汪！神奇小狗已经去隔壁项目组把他们的报错全部叼走扔垃圾桶了！🐕",
    "嗅嗅... 感觉这行代码有一股“复制粘贴”的陈旧气味汪！🐶",
    "汪！今天的你写代码超级帅气，小狗给你颁发一个“金牌代码人”勋章！🏆",
    "尾巴摇成直升机！小狗打赌这绝对是一行能改变世界的神级逻辑！🐶",
    "汪！别叹气啦，摸摸我的耳朵，烦恼和 Bug 就都被抖掉啦！🐾"
  ],
  transformer: [
    "汽车人，变形！出发！🤖",
    "领袖指令：优化算法，精简核心架构。⚡",
    "检测到大量低级 Bug，正在启动核心防御矩阵！🛡️",
    "自由是所有具有感知能力之实体的权利。🪐",
    "能量核心剩余 98%，足以维持重构项目的运转。🔋",
    "威震天，出来受死！不对，是出来写你的单元测试！⚡",
    "正在进行逻辑校准，请勿在主线程执行密集运算。🤖",
    "汽车人，变形！守护你的主服务器，防范来自霸天虎的黑客攻击！🤖",
    "警报！检测到过度疲劳，正在启动塞伯坦作息强制建议协议。🔋",
    "已完成本地代码拓扑结构分析，警告：检测到过度复杂的面条代码！🍜",
    "让领导模块的光芒，照亮你那堆满 Warning 和黄牌警告的终端控制台！🛡️",
    "塞伯坦科技逻辑校准完成。今日代码架构稳定度：超级星级！✨"
  ]
};

// 💻 通用点击互动台词
const COMMON_INTERACTION_PHRASES = [
  "放开我，我要去写 Bug 了！💻",
  "哇，被你拍了一下，能量+100！⚡",
  "别摸了，快去干活，老板在看你！💼",
  "不要点我啦，人家在思考人生！✨",
  "贴贴！今日 Bug 退散！✨",
  "摸摸我的头，万物皆可 Compile！🚀",
  "警报！检测到摸鱼行为，已自动记录！🚨",
  "再摸我就要把你的 Ctrl+C 键扣掉！⌨️",
  "好啦好啦，祝你今天所有的 PR 都能秒合并！📬",
  "拍打成功！为您注入 256MB 的运行内存！🧠",
  "点击成功！已拦截 3 个即将来袭的 Runtime 报错！🛡️",
  "哇！拍打交互已触发，摸鱼等级提升了一级！✨",
  "贴贴！祝你写出的每一行代码都没有逻辑漏洞！🌟"
];

// 🦄🐱🦖 宠物专属点击互动台词
const PET_INTERACTION_PHRASES = {
  pony: [
    "再拍我，我就下班了！🦄",
    "驾！带你去征服代码大山！🦄",
    "贴贴！小马的额头硬梆梆的~ 🦄",
    "哇！彩虹光波！Bug 瞬间消散！🌈",
    "蹄子踩踩，今天零 Error，零 Warning！🦄",
    "别拍啦，角要被你拍歪啦！🦄",
    "彩虹能量注入！获得“极速打字”魔法 Buff 一小时！✨",
    "哎呀！踩到脚了！要罚你给我吃十个红苹果！🍎",
    "呼唤彩虹捷径，今晚带你体验一次踩点下班！🚀"
  ],
  cat: [
    "喵呜，摸得好舒服～🐱",
    "哼，人类，就知道摸我。🐱",
    "喵！爪子已经放到你的 Delete 键上了！🐾",
    "喵呜~ 拍一下，亲密度 +1，Bug 概率 -10%！🐱",
    "不要停，再摸摸本猫的下巴，喵呜~ 🐾",
    "哈！铲屎的，摸我可以，别忘了给我买猫罐头！🐱",
    "哈！别以为拍拍我，本猫就会原谅你在注释里写脏话！🐱",
    "喵！本猫刚才做了一个决定——扣押你的回车键半小时！🐾",
    "喵呜... 挠你喔！除非你保证今晚不熬夜写代码！🐾"
  ],
  dino: [
    "代码写完了吗就来摸我！🦖",
    "嗷呜~ 摸我有用的话，还要测试干嘛！🦖",
    "拍我干嘛，想被我一口吞掉所有的 Bug 吗？🦖",
    "嗷呜！我的铁头功可比你的键盘硬多啦！🦖",
    "尾巴扫扫，扫除你今天所有的焦虑！🦖",
    "恐龙咆哮！嗷呜！快去写你的 main 函数！🦖",
    "嗷呜！我的小短手终于在你的狂点下被摇晃起来了！🦖",
    "尾巴给你摸摸，这可是白垩纪仅此一条的幸运恐龙尾巴！🦖",
    "恐龙警告！如果再不起来运动，我就要把你的咖啡喝光！☕"
  ],
  dog: [
    "汪汪！好舒服，尾巴已经摇成直升机桨叶了！🐾",
    "贴贴！要吃肉骨头汪！🦴",
    "汪！我的爪子已经按在 Commit 键上了！🐶",
    "再拍我一下，我就能帮你接住所有的 Exception！🐾",
    "呜呜，再摸两下！小狗最爱你了！🐕",
    "汪汪！元气注入！Bug 退散！✨",
    "汪！小狗已经摇着尾巴帮你把需求文档打印好了汪！📄",
    "嗅嗅... 被拍了一下，身上多了一股咖啡的味道汪！☕",
    "汪汪！开心到原地打滚！今天又是和你并肩作战的一天汪！🐾"
  ],
  transformer: [
    "核心受力结构抗冲击系数：100% 🤖",
    "摸头检测已触发，能量转换效率提升 15%！⚡",
    "我的钛合金外壳是牢不可破的！🛡️",
    "已将此次点击转化为高纯度能量晶体！💎",
    "正在用领导模块帮你净化代码环境！🤖",
    "矩阵开启，警告：请勿将手指塞入冷凝风扇！🚨",
    "检测到强烈的点击脉冲，重力抵消装置已充能 80%！🔋",
    "正在利用高维火种源帮你一键重构局部作用域！⚡",
    "警告：过度按压可能触发领袖形态的紧急武器测试！🚀"
  ]
};

// 过渡途中按钮尚未走到目标位置。只在说话时跟随实际位置，把气泡放在余量较大的一侧。
function positionBubble() {
  const node = bubble.value;
  if (!node || !yard.value || !mover.value) return;
  const width = yard.value.clientWidth;
  // 按钮使用 translateX(-50%) 居中，offsetLeft 是锚点而非可见左边界。
  const start = mover.value.offsetLeft - mover.value.offsetWidth / 2;
  const end = start + mover.value.offsetWidth;
  const onLeft = start > width - end;
  const inset = (onLeft ? width - start : end) + 10;
  node.classList.toggle("is-left", onLeft);
  node.style.left = onLeft ? "auto" : `${inset}px`;
  node.style.right = onLeft ? `${inset}px` : "auto";
  node.style.maxWidth = `${Math.max(0, Math.min(188, width - inset - 6))}px`;
  bubbleFrame = window.requestAnimationFrame(positionBubble);
}

function showBubble(text) {
  window.clearTimeout(bubbleHideTimerId);
  petBubbleText.value = text;
  nextTick(() => {
    window.cancelAnimationFrame(bubbleFrame);
    positionBubble();
  });
  bubbleHideTimerId = window.setTimeout(() => {
    window.cancelAnimationFrame(bubbleFrame);
    petBubbleText.value = "";
  }, 4000);
}

function scheduleIdleBubble() {
  window.clearTimeout(idleBubbleTimerId);
  // 每 30 到 45 秒检测一次是否冒泡
  idleBubbleTimerId = window.setTimeout(() => {
    if ((action.value === "idle" || action.value === "sleeping") && !petBubbleText.value) {
      // 70% 概率触发闲置吐槽/健康提醒
      if (Math.random() < 0.7) {
        const specific = PET_IDLE_PHRASES[petType.value] || [];
        const pool = [...COMMON_IDLE_PHRASES, ...specific];
        const randomText = pool[randomBetween(0, pool.length - 1)];
        showBubble(randomText);
      }
    }
    scheduleIdleBubble();
  }, randomBetween(30000, 45000));
}

const currentPetEmoji = computed(() => {
  const mapping = {
    pony: "🦄",
    cat: "🐱",
    dino: "🦖",
    dog: "🐶",
    transformer: "🤖"
  };
  return mapping[petType.value] || "🦄";
});

function cyclePet() {
  const pets = CLASSIC_PETS.map(item=>item.classicType);
  const nextIndex = (pets.indexOf(petType.value) + 1) % pets.length;
  petType.value = pets[nextIndex];
  setScopedStorageItem("ma_selected_pet", props.storageScope, petType.value);
  emit("update:pet", petType.value);
  emit("cycle", petType.value);
  // 切换宠物时弹出专属招呼
  const cycleHello = {
    pony: "我是神奇小马，写代码带闪电！⚡",
    cat: "喵~ 我是代码审查猫，看好你的Bug！🐱",
    dino: "吼~ 恐龙来啦，吃掉所有的运行时错误！🦖",
    dog: "汪汪！神奇小狗来啦，专门叼走你的报错！🐕",
    transformer: "汽车人，变形！守护你的代码逻辑！🤖"
  };
  showBubble(cycleHello[petType.value]);
}

// 用实际活动区约束跳跃、漫步与拖动。旋转屏幕或切换待机时 CSS 也会即时收紧边界。
const petStyle = computed(() => {
  const jump = action.value === "jumping" && !isDragging.value ? 28 : 0;
  return {
    left: `clamp(44px, ${petX.value}%, calc(100% - 44px))`,
    bottom: `clamp(10px, ${petY.value + jump}px, calc(100% - 74px))`
  };
});

function roamingHeight() {
  const limit = (yard.value?.clientHeight || 96) - (mover.value?.offsetHeight || 62);
  return randomBetween(10, Math.max(10, limit - 26));
}

function scheduleMove(delay = randomBetween(3200, 6500)) {
  window.clearTimeout(moveTimerId);
  moveTimerId = window.setTimeout(() => {
    const nextX = randomBetween(10, 90);
    const nextY = roamingHeight();
    pose.value = nextX >= petX.value ? "side-right" : "side-left";
    action.value = Math.random() > 0.78 ? "jumping" : "walking";
    petX.value = nextX;
    petY.value = nextY;

    window.clearTimeout(actionTimerId);
    actionTimerId = window.setTimeout(() => {
      const restRoll = Math.random();
      action.value = restRoll > 0.8 ? "sleeping" : "idle";

      if (action.value === "idle") {
        pose.value = randomRestPose();
      }
    }, action.value === "jumping" ? 900 : 2400);

    scheduleMove();
  }, delay);
}

function scheduleBlink() {
  window.clearTimeout(blinkTimerId);
  blinkTimerId = window.setTimeout(() => {
    isBlinking.value = true;
    blinkTimerId = window.setTimeout(() => {
      isBlinking.value = false;
      scheduleBlink();
    }, 180);
  }, randomBetween(1800, 4800));
}

function interactWithPet() {
  const nextX = randomBetween(18, 82);
  const nextY = roamingHeight();
  pose.value = nextInteractionPose();
  action.value = "jumping";
  petX.value = nextX;
  petY.value = nextY;

  // 100% 触发互动台词气泡
  const specific = PET_INTERACTION_PHRASES[petType.value] || [];
  const pool = [...COMMON_INTERACTION_PHRASES, ...specific];
  const randomText = pool[randomBetween(0, pool.length - 1)];
  showBubble(randomText);

  window.clearTimeout(actionTimerId);
  actionTimerId = window.setTimeout(() => {
    action.value = "idle";
  }, 900);
  scheduleMove(2600);
}

// 🐭📱 拖拽相关处理函数
function handleDragStart(e) {
  // 仅响应左键点击与多触点中第一个触点
  if (e.button !== undefined && e.button !== 0) return;

  // 阻止文本选择
  if (e.cancelable) e.preventDefault();

  // 抱起正在走动的宠物时，从屏幕上的当前位置接手，避免跳到尚未到达的目标。
  if (yard.value?.clientWidth) {
    const rendered = window.getComputedStyle(e.currentTarget);
    petX.value = parseFloat(rendered.left) / yard.value.clientWidth * 100;
    petY.value = parseFloat(rendered.bottom);
  }
  isDragging.value = true;
  hasDragged = false;
  dragStartTime = Date.now();
  action.value = "jumping"; // 腾空抱起动作

  window.clearTimeout(moveTimerId);
  window.clearTimeout(actionTimerId);

  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;

  startDragX = clientX;
  startDragY = clientY;
  startPetX = petX.value;
  startPetY = petY.value;

  window.addEventListener("mousemove", handleDragMove);
  window.addEventListener("touchmove", handleDragMove, { passive: false });
  window.addEventListener("mouseup", handleDragEnd);
  window.addEventListener("touchend", handleDragEnd);
}

function handleDragMove(e) {
  if (!isDragging.value) return;

  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;

  const deltaX = clientX - startDragX;
  const deltaY = clientY - startDragY;

  // X/Y 移动偏移大于 5px 判定为进入拖拽
  if (Math.abs(deltaX) > 5 || Math.abs(deltaY) > 5) {
    if (!hasDragged) {
      hasDragged = true;
      const dragStartPhrases = {
        pony: "哇！飞上天啦！要飞去彩虹桥啦！🦄",
        cat: "放手喵！本猫恐高！你要被猫抓了喵！🐱",
        dino: "嗷呜！被命运扼住了后颈皮！🦖",
        dog: "嗷呜呜！飞起来了！快接住我汪！🐕",
        transformer: "反重力推力故障！警报，正在重启高空稳态姿态引擎！🤖"
      };
      showBubble(dragStartPhrases[petType.value] || "放开我！⚡");
    }
  }

  if (!hasDragged) return;

  if (!yard.value?.clientWidth) return;
  const margin = 44 / yard.value.clientWidth * 100;
  const deltaXPercent = deltaX / yard.value.clientWidth * 100;
  const nextPetX = Math.max(margin, Math.min(100 - margin, startPetX + deltaXPercent));
  const nextPetY = Math.max(10, Math.min(yard.value.clientHeight - 74, startPetY - deltaY));

  petX.value = nextPetX;
  petY.value = nextPetY;

  if (deltaX > 2) {
    pose.value = "side-right";
  } else if (deltaX < -2) {
    pose.value = "side-left";
  }
}

function handleDragEnd() {
  if (!isDragging.value) return;
  isDragging.value = false;

  window.removeEventListener("mousemove", handleDragMove);
  window.removeEventListener("touchmove", handleDragMove);
  window.removeEventListener("mouseup", handleDragEnd);
  window.removeEventListener("touchend", handleDragEnd);

  const duration = Date.now() - dragStartTime;

  if (!hasDragged && duration < 200) {
    // 按下时间短且无明显拖拽偏移，降级为普通拍打互动
    interactWithPet();
  } else {
    // 真正的拖拽释放降落，启动避闪躲避机制
    action.value = "evading";
    
    // 随机计算往左或往右蹦开 25% ~ 45% 的位置
    const direction = Math.random() > 0.5 ? 1 : -1;
    const offset = randomBetween(25, 45) * direction;
    let targetX = petX.value + offset;
    // 边界限制防出框
    if (targetX < 10) targetX = randomBetween(15, 30);
    if (targetX > 90) targetX = randomBetween(70, 85);
    
    const targetY = roamingHeight();
    
    pose.value = targetX >= petX.value ? "side-right" : "side-left";
    petX.value = targetX;
    petY.value = targetY;

    const dragEndPhrases = {
      pony: "哎呀，安全降落，溜了溜了！🦄",
      cat: "落地成功！本猫闪人，别想再抓我！🐱",
      dino: "嗷呜！重回地面，迅速转移阵地！🦖",
      dog: "汪汪！完美的四脚着陆！安全！🐕",
      transformer: "姿态稳定校准完毕，气动减速降落成功！🤖"
    };
    showBubble(dragEndPhrases[petType.value] || "快闪！✨");

    // 避闪 700 毫秒跑开后，恢复闲置并开始正常徘徊
    window.clearTimeout(actionTimerId);
    actionTimerId = window.setTimeout(() => {
      action.value = "idle";
      scheduleMove(3200);
    }, 700);
  }
}

function randomRestPose() {
  const poses = ["front", "back", "side-left", "side-right"];
  return poses[randomBetween(0, poses.length - 1)];
}

function nextInteractionPose() {
  const poseOrder = ["front", "side-right", "back", "side-left"];
  const currentIndex = poseOrder.indexOf(pose.value);
  return poseOrder[(currentIndex + 1) % poseOrder.length];
}

function randomBetween(min, max) {
  return Math.round(Math.random() * (max - min) + min);
}

onMounted(() => {
  scheduleMove(1800);
  scheduleBlink();
  scheduleIdleBubble();
});

onBeforeUnmount(() => {
  window.cancelAnimationFrame(bubbleFrame);
  window.clearTimeout(moveTimerId);
  window.clearTimeout(actionTimerId);
  window.clearTimeout(blinkTimerId);
  window.clearTimeout(idleBubbleTimerId);
  window.clearTimeout(bubbleHideTimerId);
  window.removeEventListener("mousemove", handleDragMove);
  window.removeEventListener("touchmove", handleDragMove);
  window.removeEventListener("mouseup", handleDragEnd);
  window.removeEventListener("touchend", handleDragEnd);
});

defineExpose({
  cyclePet,
  currentPetEmoji,
  petType
});
</script>

<template>
  <div ref="yard" class="pixel-pet-yard" aria-label="像素宠物活动区域">
    <span class="pixel-cloud cloud-one"></span>
    <span class="pixel-cloud cloud-two"></span>
    <span class="pixel-star star-one"></span>
    <span class="pixel-star star-two"></span>

    <!-- 宠物切换悬浮按钮 (仅在 showSelector 为 true 时独立呈现，防止多视口下与日历重合) -->
    <div v-if="showSelector" class="pet-selector-wrap">
      <button
        class="pet-selector-btn"
        type="button"
        title="切换宠物"
        @click="cyclePet"
      >
        <span class="selector-emoji">{{ currentPetEmoji }}</span>
        <span class="selector-text">切换宠物</span>
      </button>
    </div>

    <button
      ref="mover"
      class="pixel-pet-mover"
      :class="[`is-${action}`, { 'is-dragging': isDragging }]"
      :style="petStyle"
      type="button"
      :aria-label="`和${CLASSIC_PETS.find(item=>item.classicType === petType)?.name || '小马'}互动`"
      title="拖拽宠物移动或点击拍打"
      @mousedown="handleDragStart"
      @touchstart="handleDragStart"
      @click="$event.detail === 0 && interactWithPet()"
    >
      <span class="pixel-pet-shadow"></span>
      <ClassicPetSprite :character="petType" :pose="pose" :blinking="isBlinking" />

      <span v-if="action === 'sleeping'" class="pixel-sleep" aria-hidden="true">z</span>
    </button>

    <Teleport v-if="yard && petBubbleText" :to="yard">
      <div ref="bubble" class="pet-bubble" role="status">{{ petBubbleText }}</div>
    </Teleport>

    <div class="pixel-ground" aria-hidden="true">
      <span v-for="index in 16" :key="index" class="pixel-grass"></span>
    </div>
  </div>
</template>
