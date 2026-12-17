// 按用户本地的自然日计算间隔，避免跨夏令时或午夜时按满 24 小时划组。
function localDay(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function groupChatHistory(conversations, search, today) {
  const query = search.trim().toLowerCase();
  const current = localDay(today);
  const groups = ["今天", "昨天", "近 7 天", "更早"].map((label) => ({ label, items: [] }));
  let count = 0;
  for (const conversation of conversations) {
    if (query && !conversation.title.toLowerCase().includes(query)) continue;
    const age = current - localDay(new Date(conversation.updatedAt || NaN));
    const index = age <= 0 ? 0 : age === 1 ? 1 : age < 7 ? 2 : 3;
    groups[index].items.push(conversation);
    count += 1;
  }
  return { groups: groups.filter((group) => group.items.length), count };
}
