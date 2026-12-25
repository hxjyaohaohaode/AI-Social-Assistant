"""分词与词云工具。

设计要点
-------
- 基于 jieba 分词库，支持自定义词典与停用词
- 提供 tokenize / extract_keywords / build_wordcloud 三个核心函数
- 词云渲染使用 wordcloud 库，可选中文字体
- 词云输出为 PNG / SVG 文件，支持自定义配色

依赖
-------
- jieba>=0.42.1
- wordcloud>=1.9.3
- matplotlib>=3.7

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import os
from collections import Counter
from typing import Dict, List, Optional, Set

from ..core.logger import logger


# 默认停用词（高频但无意义的中文词）
_DEFAULT_STOP_WORDS: Set[str] = {
    "的", "了", "和", "是", "在", "我", "有", "也", "就", "都", "而", "及",
    "与", "着", "或", "但", "不", "没有", "我们", "你们", "他们", "这个",
    "那个", "这些", "那些", "什么", "怎么", "如果", "因为", "所以", "但是",
    "可以", "能够", "应该", "需要", "已经", "正在", "将要", "可能", "也许",
    "一个", "两个", "三个", "上面", "下面", "里面", "外面", "前面", "后面",
    "现在", "以前", "以后", "刚才", "马上", "立刻", "突然", "慢慢", "一直",
    "非常", "十分", "特别", "尤其", "甚至", "比如", "例如", "总之", "此外",
}


def load_stop_words(file_path: Optional[str] = None) -> Set[str]:
    """加载停用词集合。

    Args:
        file_path: 停用词文件路径（每行一个词）。为 None 时使用默认停用词。

    Returns:
        停用词集合
    """
    stop_words = set(_DEFAULT_STOP_WORDS)
    if not file_path or not os.path.isfile(file_path):
        return stop_words

    try:
        with open(file_path, "r", encoding="utf-8") as f:
            for line in f:
                word = line.strip()
                if word and not word.startswith("#"):
                    stop_words.add(word)
        logger.info(f"加载停用词 {len(stop_words)} 个: {file_path}")
    except Exception as e:
        logger.error(f"加载停用词失败 {file_path}: {e}")

    return stop_words


def add_custom_words(words: Dict[str, str]) -> None:
    """添加自定义分词词典。

    Args:
        words: 字典 {word: pos}，pos 是词性标注（如 "n" 名词）
    """
    try:
        import jieba

        for word, pos in words.items():
            jieba.add_word(word, tag=pos)
        logger.info(f"添加自定义分词 {len(words)} 个")
    except ImportError:
        logger.warning("jieba 未安装，自定义分词无效")


def tokenize(
    text: str,
    stop_words: Optional[Set[str]] = None,
    use_hmm: bool = True,
) -> List[str]:
    """中文分词。

    Args:
        text: 待分词文本
        stop_words: 停用词集合（为 None 时使用默认停用词）
        use_hmm: 是否启用 HMM 模型（识别新词）

    Returns:
        分词后的词列表（已过滤停用词与空白）
    """
    if not text:
        return []

    try:
        import jieba
    except ImportError:
        logger.warning("jieba 未安装，使用空格分词降级")
        return [w for w in text.split() if w]

    if stop_words is None:
        stop_words = _DEFAULT_STOP_WORDS

    words = jieba.cut(text, HMM=use_hmm)
    return [w for w in words if w.strip() and w not in stop_words]


def extract_keywords(
    text: str,
    top_k: int = 20,
    with_weight: bool = False,
) -> List:
    """提取关键词（基于 TF-IDF）。

    Args:
        text: 待提取文本
        top_k: 返回关键词数量
        with_weight: 是否返回权重

    Returns:
        关键词列表（with_weight=False 时为 [word]，
        with_weight=True 时为 [(word, weight)]）
    """
    if not text:
        return []

    try:
        import jieba.analyse
    except ImportError:
        logger.warning("jieba 未安装，关键词提取降级为词频统计")
        words = tokenize(text)
        counter = Counter(words)
        if with_weight:
            total = sum(counter.values())
            return [(w, c / total) for w, c in counter.most_common(top_k)]
        return [w for w, _ in counter.most_common(top_k)]

    return jieba.analyse.extract_tags(
        text, topK=top_k, withWeight=with_weight
    )


def build_wordcloud(
    text: str,
    output_path: str,
    width: int = 800,
    height: int = 600,
    background_color: str = "white",
    font_path: Optional[str] = None,
    max_words: int = 200,
    stop_words: Optional[Set[str]] = None,
    custom_words: Optional[Dict[str, str]] = None,
) -> bool:
    """生成词云图。

    Args:
        text: 待生成词云的文本
        output_path: 输出 PNG 文件路径
        width: 图片宽度
        height: 图片高度
        background_color: 背景色
        font_path: 中文字体路径（为空时尝试使用系统字体）
        max_words: 词云显示的最大词数
        stop_words: 停用词集合
        custom_words: 自定义分词词典

    Returns:
        True 成功，False 失败
    """
    if not text:
        logger.warning("生成词云失败：文本为空")
        return False

    # 添加自定义词典
    if custom_words:
        add_custom_words(custom_words)

    # 加载停用词
    if stop_words is None:
        stop_words = _DEFAULT_STOP_WORDS

    # 分词
    words = tokenize(text, stop_words=stop_words)
    if not words:
        logger.warning("分词结果为空，无法生成词云")
        return False

    word_freq = Counter(words)

    # 尝试加载中文字体
    if not font_path:
        font_path = _detect_chinese_font()
    if not font_path:
        logger.error("未找到中文字体，无法生成词云")
        return False

    try:
        from wordcloud import WordCloud

        wc = WordCloud(
            font_path=font_path,
            width=width,
            height=height,
            background_color=background_color,
            max_words=max_words,
            colormap="viridis",
        )
        wc.generate_from_frequencies(word_freq)

        # 保存为文件
        wc.to_file(output_path)
        logger.info(f"词云已生成: {output_path}")
        return True
    except ImportError:
        logger.error("wordcloud 库未安装，无法生成词云")
        return False
    except Exception as e:
        logger.error(f"生成词云失败: {e}")
        return False


def _detect_chinese_font() -> Optional[str]:
    """检测系统中可用的中文字体路径。"""
    # Windows 常见中文字体
    win_candidates = [
        r"C:\Windows\Fonts\msyh.ttc",  # 微软雅黑
        r"C:\Windows\Fonts\msyhbd.ttc",  # 微软雅黑粗体
        r"C:\Windows\Fonts\simhei.ttf",  # 黑体
        r"C:\Windows\Fonts\simsun.ttc",  # 宋体
    ]
    # macOS 常见中文字体
    mac_candidates = [
        "/System/Library/Fonts/PingFang.ttc",
        "/Library/Fonts/Songti.ttc",
    ]
    # Linux 常见中文字体
    linux_candidates = [
        "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
        "/usr/share/fonts/truetype/arphic/uming.ttc",
    ]

    import platform
    system = platform.system()
    candidates = (
        win_candidates if system == "Windows"
        else mac_candidates if system == "Darwin"
        else linux_candidates
    )

    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


__all__ = [
    "load_stop_words",
    "add_custom_words",
    "tokenize",
    "extract_keywords",
    "build_wordcloud",
]
