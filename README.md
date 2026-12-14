# YExplorer · 小探

中国海洋大学校园研学助手。Flask 同时提供原生 JavaScript 页面和同源 API。首页、知识库、导游、宣传片和资料下载共用一套项目，无前端构建步骤。

## 现在能用什么

从[研学工作台](http://127.0.0.1:5000/campus)进入四个独立工作区。详见[演示路线、数据库结构与三创赛计划](研学课堂.md)。

| 功能 | 实现范围 | 依赖和限制 |
| --- | --- | --- |
| 研学课堂 | 多课程审批、家校确认、参加登记、任务归档、求助、商品订单与统计 | Flask + PostgreSQL。支持本地演示和密码登录，支付及应急均为演练 |
| 首页问答 | 四个学段、高中选科、流式回答、中文 Markdown、图片和文件解读、停止与重试 | 需要智谱 GLM，同一请求最多 20 MiB。当前轮带附件，历史轮只传文本 |
| 文件解析 | TXT、Markdown、DOCX 正文、带文字层的 PDF | 最多提取 10,000 字符，扫描件没有 OCR |
| 语音 | 浏览器语音输入、服务端合成朗读，外部合成失败时尝试设备语音 | 依赖浏览器支持、麦克风权限、外部语音服务和设备中文语音 |
| 研学导游 | 9 个景点、4 条路线、分学段讲解、任务、追问和行程报告 | 地图不可用时可手动选点。讲解仍需 GLM，景点坐标尚未现场核验 |
| 历史 | 浏览器 IndexedDB 存储对话、附件内容和行程。新课堂对话按已验证的学生账号隔离 | 无跨设备同步。个人历史含未标识账号的旧版对话，清除站点数据会丢失记录 |
| 地图与资料 | 景点图文、宣传片、景点史料和演讲稿 PDF | [9 个景点的图片出处](static/images/spots/SOURCES.md)和[其他视觉素材](校园视觉素材.md) |

## 启动

完整课堂需要 Docker Desktop、PowerShell 7 和 Python 3.11。双击「启动网站.bat」或在项目目录运行以下命令。只使用独立问答和普通导游时可以跳过数据库启动与初始化。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\启动研学数据库.ps1
.\.venv\Scripts\python.exe -m flask --app app init-campus
.\.venv\Scripts\python.exe run.py
```

打开 [本地首页](http://127.0.0.1:5000/) 或 [研学导游](http://127.0.0.1:5000/?view=tour)。新环境可参考 .env.example 配置，不要覆盖已有本地配置。详见[部署指南](部署指南.md)。

在初始化过的教学库中，按需运行 `python -m flask --app app add-campus-samples`。原有海大示例班可增加 8 节课、配套讲义和课堂档案，重复执行会跳过。详见[扩充示例班](研学课堂.md#扩充示例班)。

## 界面规范

打开[小探标准色卡](http://127.0.0.1:5000/palette.html) 或用浏览器直接打开 [static/palette.html](static/palette.html)，可以切换明暗预览、查看文字对比度、复制色值或 CSS 变量。问答、导游和四个工作区共享 [tokens.css](static/css/tokens.css)。海大蓝用于主要操作和当前选项。玻璃效果主要用于悬浮输入框、工具栏和导航，系统开启降低透明度或增强对比度时改用实色。

交互图标统一使用[本地 Lucide 图标集](static/images/icons/SOURCES.md)，保留校名、头像、商品和景点图。图标与许可文件随发布包分发，运行时无须访问图标服务。

## 代码入口

- app/__init__.py 负责应用工厂、静态资源、配置和知识库。app/chat.py 负责请求校验、GLM 和流式事件。app/media.py 负责文档与语音。
- static/js/main.js 负责输入区和页面组装。chat.js 管理对话，attachments.js 管理附件，prompt.js 管理分学段提示，storage.js 管理浏览器数据库。
- 普通聊天和导游共用 chat-api.js、markdown.js 和 speech.js。服务端把模型的结构化思考和带标记的思考段与正文分开，仅发送思考状态。默认模型若未给出独立的推理字段或明确的思考起点，服务端会暂存这次回复，发现异常结束标签或明显的草稿开头时提示重试。检测到连续的相同长句或多次重复的短句循环时会结束上游读取。规则不判断语义相似度，也无法识别所有无标记草稿。
- router.js 管理视图切换。tour-guide.js 管理行程，tour-data.js 保存景点与路线，tour-map.js 和 map-page.js 共用 amap.js。
- knowledge_base/ 是问答资料的唯一来源，启动时先读 core.md，再读取其他 Markdown 文件。脚本 scripts/extract_docx.py 会用海大资料中的两个 Word 原稿覆盖 introduction.md 和 yushan.md，执行前检查手工修改。
- scripts/legacy/ 归档早期调试页和会直接请求本地服务的旧脚本，仅供参考。早期设计稿不代表当前实现。请使用 tests/ 做回归验证。

## 验证

```powershell
.\.venv\Scripts\Activate.ps1
python -m unittest discover -s tests -v
python -m unittest tests.chat_backend
node --test tests/*.test.mjs
python -m pip install playwright
python -m playwright install chromium webkit
python -m tests.browser_smoke
python -m tests.chat_browser
python -m tests.map_smoke
python -m tests.navigation_smoke
python -m tests.navigation_smoke --webkit
python -m tests.portal_smoke
python -m tests.portal_navigation
python -m tests.chat_history
python -m tests.campus_samples
```

使用已安装项目依赖的 Python 和 Node 24。最后四项需本地 Docker 数据库，在自动创建和清理的独立 schema 中运行。浏览器回归使用本地临时服务和独立浏览器上下文。外部请求使用测试响应，覆盖数据库升级、账号隔离、附件、流中断、课程授权、任务与报告、订单履约、示例数据重复导入和慢网下的草稿保护。

## 迁移前的优先事项

1. 在预发布域名上验证真实模型、语音、地图搜索、定位和路线。两处地图原来的中心坐标相互冲突，当前沿用导游数据的中心，路线连线只表示站点顺序。
2. 公开访问前设置调用配额、服务端限流、上传解析资源上限和日志保留规则。问答和附件文本会发送给模型，朗读文本会发送给语音服务。上线前明确用户告知和删除流程。
3. 课堂账号和 PostgreSQL 已独立接入，原问答与行程仍保存在浏览器。换域名不会自动迁移旧浏览器记录，如需保留应先在原域名提供导出。后续可在 storage.js 后面增加同步层，并补行程恢复与冲突处理。
