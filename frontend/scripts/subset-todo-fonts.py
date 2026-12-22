"""离线重建待办字体。仅生成资源时需要 fonttools[woff]，前端构建无需 Python。"""
from itertools import groupby
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

SRC = Path(__file__).resolve().parents[1] / "src"
FONTS = SRC / "assets/fonts"
OUT = FONTS / "todo"
WEIGHTS = {400: "regular", 600: "semibold"}

# 日期、常用活动和任务类别。只使用随仓库发布的文本，不读取用户的待办。
EVERYDAY = """
一二三四五六七八九十百千万零两周星期今明昨天前后早中晚午凌晨点分秒小时刻半
年月日号本上下个每季度农历正初廿卅闰冬腊春夏秋元旦春节清明劳动端午儿童中秋国庆假期休息调班
工作学习生活安排计划提醒待办任务完成会议项目沟通客户申请审批合同财务付款收支管理报销出差
采购购物日用食品快递交通旅行家庭植物养护宠物运动健身健康饮食喝水家务清洁整理个人兴趣读书
"""


def groups(codepoints):
    # 界面与跨字符排版使用的标点、拉丁字母、组合字符放在基础片。
    han = {cp for cp in codepoints if 0x4E00 <= cp <= 0x9FFF}
    todo = set(map(ord, EVERYDAY))
    app = set()
    for path in SRC.rglob("*"):
        if path.suffix in (".vue", ".js"):
            chars = set(map(ord, path.read_text(encoding="utf-8")))
            app.update(chars)
            if "todo" in path.stem.lower():
                todo.update(chars)
    yield "base", (codepoints - han) | (han & todo)
    # 复用项目常用字。少数字符不应同时触发多个相距很远的汉字分片。
    yield "han-1", (han & app) - todo
    remaining = sorted(han - todo - app)
    for i in range(0, len(remaining), 900):
        yield f"han-{i // 900 + 2}", set(remaining[i:i + 900])


def unicode_ranges(codepoints):
    for _, run in groupby(enumerate(sorted(codepoints)), lambda item: item[1] - item[0]):
        values = [cp for _, cp in run]
        first, last = values[0], values[-1]
        yield f"U+{first:X}" if first == last else f"U+{first:X}-{last:X}"


def build():
    OUT.mkdir(exist_ok=True)
    css = ["/* 由 frontend/scripts/subset-todo-fonts.py 生成。许可见上级目录 OFL-NotoSansSC.txt。 */"]
    options = subset.Options()
    options.layout_features = ["*"]
    options.name_IDs = ["*"]
    sources = {weight: FONTS / f"noto-sans-sc-{variant}.woff2" for weight, variant in WEIGHTS.items()}
    originals = [TTFont(path) for path in sources.values()]
    codes = set(originals[0].getBestCmap())
    assert all(set(font.getBestCmap()) == codes for font in originals)
    selectors = {cp for font in originals for table in font["cmap"].tables
                 if table.format == 14 for cp in table.uvsDict}
    seen = set()
    for label, points in groups(codes):
        assert points and seen.isdisjoint(points), label
        seen.update(points)
        ranges = list(unicode_ranges(points))
        lines = [", ".join(ranges[i:i + 12]) for i in range(0, len(ranges), 12)]
        # 相同范围的两个字重相邻，便于传输时压缩重复的 CSS。
        for weight, source in sources.items():
            filename = f"todo-{weight}-{label}.woff2"
            font = TTFont(source, recalcTimestamp=False)
            sub = subset.Subsetter(options)
            sub.populate(unicodes=points | selectors)
            sub.subset(font)
            font.save(OUT / filename)
            assert set(TTFont(OUT / filename).getBestCmap()) == points, filename
            css.extend([
                "@font-face {",
                '  font-family: "Todo Sans SC";',
                "  font-style: normal;",
                f"  font-weight: {weight};",
                "  font-display: swap;",
                f'  src: url("./{filename}") format("woff2");',
                "  unicode-range: " + ",\n    ".join(lines) + ";",
                "}",
            ])
    assert codes == seen
    (OUT / "fonts.css").write_text("\n".join(css) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    build()
