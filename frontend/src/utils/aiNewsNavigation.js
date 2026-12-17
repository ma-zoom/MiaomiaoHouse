export function newsAnchor(item) {
  const prefix = item.issueDate ? `match-${item.issueDate}` : "news";
  return `${prefix}-${item.id.replace("#", "")}`;
}

export function groupNewsResults(items) {
  const dates = new Map();
  for (const item of items) {
    if (!dates.has(item.issueDate)) dates.set(item.issueDate, []);
    dates.get(item.issueDate).push(item);
  }
  return Array.from(dates, ([name, items]) => ({ name, items }));
}

export function filterNewsOutline(groups, keyword) {
  const query = keyword.trim().toLowerCase();
  if (!query) return groups;
  return groups.map((group) => {
    if (group.name.toLowerCase().includes(query)) return group;
    const items = group.items.filter((item) => `${item.id} ${item.title}`.toLowerCase().includes(query));
    return { ...group, items };
  }).filter((group) => group.items.length);
}

export function countNews(groups) {
  return groups.reduce((count, group) => count + group.items.length, 0);
}
