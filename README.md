# 应急救援记录仪

救援队员离线记录出警任务、人员状态和装备消耗，回站后核对本机留存日志并上传指挥中心。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 任务登记 | `mission` | 任务 | 任务编号、报警时间、事故类型 |
| 出动班组 | `team` | 班组 | 班组编号、值班日期、出勤人员 |
| 伤员登记 | `casualty` | 伤员 | 伤员编号、伤情等级、初步处置 |
| 装备消耗 | `supply` | 装备消耗 | 消耗编号、装备名称、消耗数量 |
| 检伤分类 | `triage` | 检伤 | 检伤编号、分类颜色、处置优先 |
| 区域管控 | `area` | 区域 | 区域编号、管控级别、警戒范围 |
| 生命体征 | `vital` | 体征 | 体征编号、心率读数、血氧浓度 |
| 转运记录 | `transport` | 转运 | 转运编号、伤员编号、目的地院 |
| 危险辨识 | `hazard` | 危险 | 危险编号、危险类型、危险等级 |
| 收队总结 | `debrief` | 总结 | 总结编号、任务编号、经验记录 |
| 通讯记录 | `comm` | 通讯 | 通讯编号、通讯时间、通话对象 |
| 现场气象 | `weather` | 气象 | 记录时间、风向角度、风速读数 |
| 演练记录 | `drill` | 演练 | 演练编号、演练主题、演练日期 |
| 车辆检查 | `gear` | 车辆 | 车辆编号、检查日期、燃油余量 |
| 急救包清单 | `medkit` | 急救包 | 包体编号、物品名称、现有数量 |
| 氧气余量 | `oxygen` | 氧气 | 瓶体编号、当前压力、预估时长 |
| 队员定位 | `position` | 定位 | 定位编号、队员编号、经度坐标 |
| 水源定位 | `hydrant` | 水源 | 水源编号、水源类型、水源压力 |
| 障碍物标记 | `barrier` | 障碍 | 障碍编号、障碍类型、障碍位置 |
| 出警简报 | `report` | 简报 | 简报编号、任务摘要、处置时长 |

## 交接候车视图与检伤接车凭条（T41–T45 现场）

转运记录模块之外，新增独立的交接候车子系统，路由 `/handover`（左侧导航「交接候车」），
并把候车板内嵌到 `/transport`、把检伤接车凭条桌内嵌到 `/triage`。

- 领域与状态机：`frontend/src/domain/handover.ts`（纯函数，不依赖 DOM）。
- 持久化与并发：`frontend/src/api/handover-service.ts`，整份状态存于
  `localStorage` 键 `rescue-logger:handover-v1`；所有写动作经 Web Locks
  （不支持时退化为页内串行队列）互斥，临界区内重读最新文档，保证同一伤员
  并发领取只产生一张有效凭条；监听 `storage` 事件同步其他标签页的改派。
- 界面组件：`frontend/src/views/HandoverView.vue`、
  `frontend/src/components/handover/WaitingBoard.vue`（目的地 × 等候状态分列、
  触摸/点按领取、手势身份绑定防护、改派弹窗、通知流、手势日志）、
  `PickupDesk.vue`（凭条列表、唯一选中、登记转运方式/车辆并签认回写）、
  `RecordModal.vue`（原凭条快照、改派取舍、接车审计、A/B 历史）。
- 业务规则：领单确认后、检伤签认前改派到另一医院/候车组（如 T42 由医院A改派
  医院B），原凭条置「改派失效」并生成取舍记录，须由新组重新领取新凭条；
  已检伤采用的凭条与实际接车医院、车辆、转运方式快照不可变（如 T41 先在医院A
  接车后改派医院B，A 记录保留）。检伤签认同时回写 `rescue-logger:entries`
  的 `triage` 模块（`TRIA-T41` 等记录）。
- 浏览器自动化/控制台 API：页面加载后提供 `window.handover`，含
  `reset() / state() / board() / claim(id, actor?) / reassign(id, hospital, opts) /
  probe(id, voucherId?, actor?) / adopt(voucherId, payload) /
  getOrder / getVoucher / getAttempts / getDecisions / getNotices / getGestureLog`。
- 关键 `data-testid`：`handover-page`、`tab-board`、`tab-desk`、
  `waiting-column`（`data-col-key="医院A｜待领取"`）、`order-card-T41`、
  `claim-T41`、`claimer-T42`、`notice-list`、`select-voucher-JCPZ-T42-01`、
  `adopt-transport-method`、`adopt-vehicle-no`、`adopt-voucher`、`adopt-result`、
  `record-modal`、`decision-conclusion`、`modal-attempt-pickup`、`board-message`、
  `gesture-log`、`transport-handover-embed`、`triage-pickup-embed`。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `rescue-logger:entries` 这一项，或调用 `resetModule(模块)`。
