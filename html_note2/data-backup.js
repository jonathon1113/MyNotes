/**
 * 知识库笔记数据
 * 新增笔记：只需在 NOTES 数组中添加一个新对象即可
 * 无需修改 HTML / CSS / JS 文件
 */
const NOTES = [
  {
    id: "ospf-basics",
    title: "OSPF 路由协议详解",
    category: "路由协议",
    tags: ["OSPF", "动态路由", "链路状态", "IGP"],
    updateTime: "2026-06-08",
    content: `# OSPF 路由协议详解

> OSPF（Open Shortest Path First）是一种广泛应用于企业网络和运营商网络的内部网关协议（IGP）。它基于 Dijkstra 最短路径优先算法，能够快速收敛并支持大规模网络。

## 1. OSPF 基础概念

### 1.1 协议特点

OSPF 是一个链路状态（Link-State）路由协议，具有以下特点：

- **快速收敛**：链路状态变化时立即泛洪 LSA，收敛速度快
- **无环路**：基于 SPF 算法，保证无路由环路
- **支持区域划分**：采用分层设计，支持大规模网络
- **触发更新**：只在拓扑变化时发送更新，减少带宽占用
- **组播更新**：使用 224.0.0.5/6 进行邻居发现和更新

### 1.2 OSPF 区域划分

OSPF 采用两层区域结构：

\`\`\`
Area 0 (Backbone Area)
├── Area 1
├── Area 2
└── Area 3
\`\`\`

| 区域类型 | 说明 | 用途 |
|---------|------|------|
| Backbone Area (Area 0) | 骨干区域 | 所有区域必须连接骨干区域，用于汇总路由 |
| Standard Area | 标准区域 | 接收所有类型的 LSA |
| Stub Area | 末节区域 | 不接收外部路由（Type-5 LSA） |
| Totally Stubby Area | 完全末节区域 | 不接收外部和汇总路由 |
| NSSA | 次末节区域 | 允许注入少量外部路由 |

## 2. OSPF 工作原理

### 2.1 邻居建立过程

OSPF 邻居关系建立需要经历以下状态机：

\`\`\`mermaid
graph TD
    A[Down 初始状态] --> B[Init 收到Hello包]
    B --> C[2-Way 邻居关系建立]
    C --> D[ExStart 交换初始状态]
    D --> E[Exchange 交换状态]
    E --> F[Loading 加载状态]
    F --> G[Full 完全邻接]
\`\`\`

**邻居状态说明：**

1. **Down**：未收到邻居 Hello 包
2. **Init**：收到 Hello 包，但双向通信未建立
3. **2-Way**：双向通信建立成功
4. **ExStart**：确定主/从关系和初始序列号
5. **Exchange**：交换 DBD 数据库描述报文
6. **Loading**：交换 LSR/LSU 报文
7. **Full**：完全邻接关系建立

### 2.2 OSPF 报文类型

OSPF 使用以下五种报文类型：

| 报文类型 | 功能 | 封装 |
|---------|------|------|
| Hello | 邻居发现与维护 | 组播 224.0.0.5 |
| DBD (Database Description) | 数据库描述 | 单播 |
| LSR (Link State Request) | 请求链路状态 | 单播 |
| LSU (Link State Update) | 发送链路状态 | 单播 |
| LSAck (Link State Acknowledgment) | 确认报文 | 单播 |

### 2.3 DR/BDR 选举机制

在多路访问网络（MA）中，OSPF 会选举 DR（Designated Router）和 BDR（Backup Designated Router）：

\`\`\`mermaid
graph LR
    A[Router A] -->|Hello| B[DR/BDR选举]
    A -->|Hello| B
    C[Router B] -->|Hello| B
    C -->|Hello| B
    D[Router C] -->|Hello| B
    D -->|Hello| B
    B --> E[DR: Router A / BDR: Router B]
\`\`\`

**选举规则：**
1. 首先比较接口优先级（默认 1，范围 0-255）
2. 优先级为 0 的接口不参与选举
3. 优先级相同则比较 Router ID
4. Router ID 越大越优先

## 3. OSPF 高级特性

### 3.1 LSA 类型

OSPF 使用多种类型的 LSA 来描述网络拓扑：

| LSA 类型 | 名称 | 产生者 | 传播范围 | 用途 |
|---------|------|-------|---------|------|
| Type-1 | Router LSA | 所有路由器 | 本区域 | 描述直连链路 |
| Type-2 | Network LSA | DR | 本区域 | 描述 MA 网络 |
| Type-3 | Summary LSA | ABR | 除 Stub 外 | 区域间路由汇总 |
| Type-4 | Summary LSA | ABR | 除 Stub 外 | 描述 ASBR 位置 |
| Type-5 | External LSA | ASBR | 整个 AS | 外部路由 |

### 3.2 OSPF 路由计算公式

OSPF 使用 Cost 作为路由度量值，计算公式如下：

$$
Cost = \\frac{10^8}{接口带宽(bps)}
$$

常用接口类型的默认 Cost 值：

| 接口类型 | 带宽 | Cost 值 |
|---------|------|--------|
| 10GE | 10 Gbps | 1 |
| GE | 1 Gbps | 1 |
| FastEthernet | 100 Mbps | 1 |
| E1 | 2.048 Mbps | 48 |
| Serial | 1.544 Mbps | 64 |

### 3.3 OSPF 网络类型

| 网络类型 | 邻居关系 | DR/BDR | Hello 间隔 | 邻居失效时间 |
|---------|---------|-------|-----------|-------------|
| Broadcast | 自动发现 | 需要 | 10s | 40s |
| Point-to-Point | 自动发现 | 不需要 | 10s | 40s |
| NBMA | 手动配置 | 需要 | 30s | 120s |
| Point-to-Multipoint | 自动发现 | 不需要 | 30s | 120s |

## 4. OSPF 配置

### 4.1 基础配置

\`\`\`bash
# 启用 OSPF 进程
router ospf 1

# 配置 Router ID
router-id 1.1.1.1

# 宣告网络
network 192.168.1.0 0.0.0.255 area 0
network 10.0.0.0 0.0.0.255 area 1

# 配置接口优先级
interface GigabitEthernet0/0
 ip ospf priority 100

# 配置接口 Cost
interface GigabitEthernet0/0
 ip ospf cost 10

# 配置 Hello 间隔
interface GigabitEthernet0/0
 ip ospf hello-interval 15
\`\`\`

### 4.2 区域认证配置

\`\`\`bash
# 明文认证
interface GigabitEthernet0/0
 ip ospf authentication
 ip ospf authentication-key cisco123

# MD5 认证
interface GigabitEthernet0/0
 ip ospf authentication message-digest
 ip ospf message-digest-key 1 md5 cisco123
\`\`\`

### 4.3 验证命令

\`\`\`bash
# 查看 OSPF 邻居关系
show ip ospf neighbor

# 查看 OSPF 路由表
show ip route ospf

# 查看 OSPF 数据库
show ip ospf database

# 查看 OSPF 接口
show ip ospf interface

# 查看 OSPF 进程信息
show ip ospf
\`\`\`

**输出示例：**

\`\`\`
Router# show ip ospf neighbor

Neighbor ID     Pri   State           Dead Time   Address         Interface
192.168.1.2       1   FULL/DR         00:00:35    192.168.1.2     Gi0/0
192.168.1.3       1   FULL/BDR        00:00:38    192.168.1.3     Gi0/1
10.0.0.2          1   FULL/DR         00:00:32    10.0.0.2        Se0/0/0
\`\`\`

## 5. OSPF 故障排查

### 5.1 常见问题与解决方案

| 问题现象 | 可能原因 | 解决方法 |
|---------|---------|---------|
| 邻居关系无法建立 | 区域 ID 不匹配 | 统一区域 ID |
| 邻居关系卡在 Init | 认证配置错误 | 检查认证密钥 |
| 邻居关系卡在 2-Way | 优先级配置问题 | 调整优先级 |
| 路由不完整 | 网络类型不匹配 | 统一网络类型 |
| Hello 包被过滤 | ACL 或防火墙 | 检查访问控制列表 |

### 5.2 排查流程图

\`\`\`mermaid
flowchart TD
    A[邻居关系异常] --> B{检查物理连接}
    B -->|正常| C{检查 Hello 包}
    B -->|异常| D[检查网线和设备]
    C -->|收到| E{检查区域 ID}
    C -->|未收到| F[检查 ACL 和防火墙]
    E -->|匹配| G{检查认证}
    E -->|不匹配| H[统一区域 ID]
    G -->|成功| I{检查 Hello/Dead 间隔}
    G -->|失败| J[检查认证密钥]
    I -->|匹配| K[检查网络类型]
    I -->|不匹配| L[统一 Hello/Dead 间隔]
    K -->|匹配| M[检查 MTU]
    K -->|不匹配| N[统一网络类型]
\`\`\`

## 6. 总结

OSPF 是现代企业网络中最重要的路由协议之一，其分层设计、快速收敛和无环路的特性使其成为大规模网络的首选。理解 OSPF 的工作原理和配置方法对于网络工程师至关重要。

**关键知识点：**
- 链路状态路由协议，基于 SPF 算法
- 支持区域划分，骨干区域必须连续
- 邻居状态机包含 7 个状态
- DR/BDR 选举基于优先级和 Router ID
- 5 种 LSA 类型覆盖不同路由信息`
  },
  {
    id: "bgp-details",
    title: "BGP 边界网关协议详解",
    category: "路由协议",
    tags: ["BGP", "路径向量", "EGP", "AS", "路由策略"],
    updateTime: "2026-06-08",
    content: `# BGP 边界网关协议详解

> BGP（Border Gateway Protocol）是互联网的核心路由协议，用于在不同自治系统（AS）之间交换路由信息。作为唯一的 EGP（Exterior Gateway Protocol），BGP 负责维护全球互联网的路由可达性。

## 1. BGP 基础概念

### 1.1 什么是 BGP

BGP 是一种路径向量（Path Vector）协议，设计用于在多个自治系统之间进行路由选择。与 IGP 不同，BGP 更加关注路由策略和路径控制。

**BGP 的主要特点：**
- **路径向量**：携带完整 AS 路径信息，支持路由策略
- **增量更新**：仅发送变化的路由，减少带宽占用
- **可靠的传输**：使用 TCP 端口 179，确保传输可靠
- **丰富的路由属性**：支持多种路径属性，便于策略控制
- **支持 CIDR 和路由聚合**：优化路由表大小

### 1.2 BGP 与其他协议对比

| 特性 | BGP | OSPF | EIGRP |
|------|-----|------|-------|
| 协议类型 | 路径向量 | 链路状态 | 混合 |
| 应用场景 | AS 间 | AS 内 | AS 内 |
| 收敛速度 | 较慢 | 快 | 快 |
| 路由属性 | 丰富 | 简单 | 中等 |
| TCP 端口 | 179 | 无 | 无 |
| 最大跳数 | 无限制 | 无限制 | 100 |

### 1.3 自治系统（AS）

自治系统是具有统一管理策略的一组网络设备的集合，由 IANA 分配唯一的 AS 号（1-65535）。

\`\`\`mermaid
graph LR
    A[AS 65001] -->|eBGP| B[AS 65002]
    B -->|eBGP| C[AS 65003]
    A -->|iBGP| D[AS 65001]
    D -->|iBGP| E[AS 65001]
\`\`\`

**AS 号范围说明：**

| 范围 | 说明 | 用途 |
|------|------|------|
| 1-64511 | 公有 AS 号 | Internet 运营商 |
| 64512-65535 | 私有 AS 号 | 企业内部网络 |

## 2. BGP 工作原理

### 2.1 BGP 邻居建立

BGP 邻居关系建立在 TCP 连接之上，需要经历以下状态机：

- **Idle**：初始状态，拒绝所有连接
- **Connect**：正在等待 TCP 连接完成
- **Active**：TCP 连接失败，尝试重新连接
- **OpenSent**：已发送 Open 报文，等待对方响应
- **OpenConfirm**：收到对方 Open，正在等待 Keepalive
- **Established**：邻居关系建立成功，开始交换路由

### 2.2 BGP 消息类型

| 消息类型 | 作用 | 触发条件 |
|---------|------|---------|
| Open | 建立邻居关系，协商参数 | 首次建立连接 |
| Update | 通告路由信息 | 路由变化时 |
| Keepalive | 维持邻居关系 | 周期性发送 |
| Notification | 报告错误，关闭连接 | 发生错误时 |

### 2.3 BGP 路由属性

**关键路由属性详解：**

1. **Origin**：路由来源
   - IGP（i）：通过 network 命令注入
   - EGP（e）：通过 EGP 协议学到（已淘汰）
   - Incomplete（?）：通过其他方式注入

2. **AS_Path**：AS 路径列表，用于环路检测和路由选择

3. **Next_Hop**：下一跳地址
   - eBGP：更新为发送路由器地址
   - iBGP：保持不变（除非配置 next-hop-self）

4. **Local_Preference**：本地优先级（默认 100，值越大越优先）

5. **MED**：多出口鉴别器（默认 0，值越小越优先）

## 3. BGP 路由选择

### 3.1 选路原则（13 条）

\`\`\`
BGP 路由选择顺序：
1. 最高 Weight（思科专有，本地有效）
2. 最高 Local Preference（全局有效）
3. 本地路由（聚合、起源）
4. 最短 AS_Path
5. 最低 Origin（IGP > EGP > Incomplete）
6. 最低 MED
7. eBGP > iBGP
8. 最近的 IGP 下一跳（递归查找）
9. 到达 Next_Hop 的最优路由
10. 最老路由（建立时间最早）
11. 最低 Router ID
12. 最短 Cluster List
13. 最低邻居地址
\`\`\`

### 3.2 路径属性权重计算

$$
Weight_{最终} = Weight_{配置} + Local\\_Pref + MED
$$

其中：
- $Weight_{配置}$：手动配置的权重值（0-65535）
- $Local\\_Pref$：本地优先级（默认 100）
- $MED$：多出口鉴别器（默认 0）

### 3.3 路由策略示例

\`\`\`mermaid
flowchart TD
    A[AS 100] -->|10.0.0.0/24| B{选择最佳路径}
    C[AS 200] -->|10.0.0.0/24| B
    B -->|Local_Pref: 200| D[优选路径]
    B -->|Local_Pref: 100| E[次选路径]
\`\`\`

## 4. BGP 配置

### 4.1 基础配置

\`\`\`bash
# 启用 BGP，指定 AS 号
router bgp 65001
 bgp router-id 1.1.1.1
 neighbor 192.168.1.2 remote-as 65002
 neighbor 10.0.0.2 remote-as 65001

# 宣告网络
network 10.0.0.0 mask 255.255.0.0

# 关闭同步（现代网络通常需要）
no synchronization

# 启用路径选择
bgp bestpath as-path multipath-relax
\`\`\`

### 4.2 iBGP 配置

\`\`\`bash
router bgp 65001
 bgp router-id 1.1.1.1
 # iBGP 邻居配置
 neighbor 10.0.0.2 remote-as 65001
 neighbor 10.0.0.2 next-hop-self
 neighbor 10.0.0.3 remote-as 65001
 neighbor 10.0.0.3 next-hop-self
 # 路由反射器配置
 neighbor 10.0.0.2 route-reflector-client
\`\`\`

### 4.3 路由策略配置

\`\`\`bash
# 配置本地优先级
router bgp 65001
 neighbor 192.168.1.2 route-map LOCAL_PREF in

route-map LOCAL_PREF permit 10
 set local-preference 200

# 配置 MED
router bgp 65001
 neighbor 192.168.1.2 route-map MED out

route-map MED permit 10
 match as-path AS_LIST
 set metric 50

ip as-path access-list AS_LIST permit ^65002_
\`\`\`

### 4.4 路由聚合

\`\`\`bash
router bgp 65001
 ! 手动聚合
 aggregate-address 192.168.0.0 255.255.0.0
 ! 聚合并抑制明细路由
 aggregate-address 192.168.0.0 255.255.0.0 summary-only
 ! 聚合并设置原子聚合属性
 aggregate-address 192.168.0.0 255.255.0.0 as-set
\`\`\`

### 4.5 验证命令

\`\`\`bash
# 查看 BGP 邻居
show ip bgp summary

# 查看 BGP 路由表
show ip bgp

# 查看特定路由详情
show ip bgp 10.0.0.0/8

# 查看邻居详细信息
show ip bgp neighbors

# 查看 BGP 路径属性
show ip bgp paths
\`\`\`

## 5. BGP 高级特性

### 5.1 Route Reflector（路由反射器）

解决 iBGP 全互联问题：

\`\`\`mermaid
graph TD
    A[RR - Router ID 1.1.1.1] -->|反射| B[Client 1]
    A -->|反射| C[Client 2]
    A -->|反射| D[Client 3]
    B -.->|反射学习| C
    C -.->|反射学习| D
    D -.->|反射学习| B
\`\`\`

### 5.2 BGP 安全特性

| 特性 | 说明 | 配置 |
|------|------|------|
| MD5 认证 | TCP 会话加密验证 | neighbor x.x.x.x password xxx |
| Route Dampening | 抑制不稳定路由 | bgp dampening |
| TTL Security | 防止 TTL 攻击 | neighbor x.x.x.x ttl-security hops 1 |
| Route Filtering | 过滤不需要的路由 | neighbor x.x.x.x prefix-list xxx |

## 6. 故障排查

| 问题现象 | 可能原因 | 解决方法 |
|---------|---------|---------|
| BGP 邻居无法建立 | AS 号配置错误 | 检查 remote-as 参数 |
| TCP 连接失败 | ACL 阻塞端口 179 | 检查防火墙规则 |
| 路由不学习 | 路由策略过滤 | 检查 route-map 和 filter-list |
| 路由选择错误 | 选路原则不熟悉 | 理解 13 条选路原则 |
| 路由震荡 | 路由不稳定 | 启用 Route Dampening |

## 7. 总结

BGP 是互联网的核心路由协议，理解其工作原理对于网络工程师至关重要。掌握 BGP 的邻居建立、路由属性、选路原则和配置方法，能够有效设计和维护大规模网络。

**核心要点：**
- 基于 TCP 179 端口的路径向量协议
- 支持丰富的路由策略
- 13 条选路原则需要熟记
- iBGP 需要全互联或使用 RR
- 安全配置和路由过滤是必备技能`
  },
  {
    id: "mpls-basics",
    title: "MPLS 多协议标签交换",
    category: "MPLS技术",
    tags: ["MPLS", "标签交换", "LDP", "VPN", "流量工程"],
    updateTime: "2026-06-08",
    content: `# MPLS 多协议标签交换

> MPLS（Multi-Protocol Label Switching）是一种在网络中转发数据包的技术，通过在数据包前添加标签来加速转发过程。它能够支持多种协议（如 IP、IPv6、IPX 等），因此称为"多协议"。

## 1. MPLS 基础概念

### 1.1 什么是 MPLS

MPLS 是一种介于第 2 层（数据链路层）和第 3 层（网络层）之间的技术，通过在数据包前添加短而定长的标签来实现快速转发。

**MPLS 的核心优势：**
- **快速转发**：基于标签查表，无需解析 IP 头部
- **流量工程**：精确控制数据流的路径
- **VPN 支持**：轻松构建 Layer 3 VPN 和 Layer 2 VPN
- **QoS 保障**：支持差分服务（Diffserv）
- **多协议支持**：可处理 IP、IPv6、以太网等多种数据包

### 1.2 MPLS 与传统 IP 转发对比

| 特性 | 传统 IP 转发 | MPLS 转发 |
|------|-------------|-----------|
| 转发依据 | 路由表最长匹配 | 标签转发表（LFIB） |
| 每跳处理 | 解析 IP 头部 + 路由查找 | 标签交换 |
| 复杂度 | O(n) 最长前缀匹配 | O(1) 固定长度标签 |
| QoS | 困难 | 容易（通过 EXP 位） |
| 流量工程 | 有限 | 强大 |

### 1.3 MPLS 标签结构

**标签字段说明：**

| 字段 | 长度 | 说明 |
|------|------|------|
| Label | 20 位 | 标签值，范围 0-1048575 |
| EXP | 3 位 | 实验位，用于 QoS 和 CoS |
| Bottom of Stack | 1 位 | 栈底标识，1 表示最后一个标签 |
| TTL | 8 位 | 生存时间，防止环路 |

## 2. MPLS 工作原理

### 2.1 MPLS 组件

| 组件 | 说明 | 功能 |
|------|------|------|
| LSR (Label Switching Router) | 标签交换路由器 | 参与标签分发和交换 |
| LER (Label Edge Router) | 标签边缘路由器 | 入口/出口设备，压入/弹出标签 |
| LSP (Label Switched Path) | 标签交换路径 | 数据转发的路径 |
| LIB (Label Information Base) | 标签信息库 | 存储本地标签信息 |
| LFIB (Label Forwarding Information Base) | 标签转发信息库 | 实际用于转发的表 |

### 2.2 MPLS 数据转发流程

\`\`\`mermaid
flowchart LR
    A[CE1] -->|IP| B[LER1 入口]
    B -->|Push Label| C[LSR1]
    C -->|Swap Label| D[LSR2]
    D -->|Swap Label| E[LSR3]
    E -->|Pop Label| F[LER2 出口]
    F -->|IP| G[CE2]
\`\`\`

**转发过程说明：**

1. **Ingress LER**：在入口处，压入（Push）标签
2. **Transit LSR**：在中间节点，交换（Swap）标签
3. **Egress LER**：在出口处，弹出（Pop）标签

### 2.3 MPLS 标签操作

| 操作 | 说明 | 场景 |
|------|------|------|
| Push | 压入标签 | 入口 LER 添加标签 |
| Swap | 交换标签 | 中间 LSR 替换标签 |
| Pop | 弹出标签 | 出口 LER 移除标签 |
| Untag | 移除标签栈 | PHP（倒数第二跳弹出） |

## 3. MPLS 标签分发协议（LDP）

### 3.1 LDP 概述

LDP（Label Distribution Protocol）是 MPLS 的标签分发协议，用于在 LSR 之间建立 LSP。

**LDP 消息类型：**

| 消息类型 | 功能 |
|---------|------|
| Hello | 发现邻居，维持会话 |
| Initialization | 协商会话参数 |
| Keepalive | 维持 TCP 连接 |
| Address | 宣告路由信息 |
| Label Mapping | 分发标签绑定 |
| Withdraw | 撤销标签绑定 |
| Release | 释放标签资源 |
| Notification | 报告错误信息 |

### 3.2 LDP 配置

\`\`\`bash
# 全局启用 MPLS
mpls ip

# 启用 LDP
mpls label protocol ldp

# 配置 LDP 路由器 ID
mpls ldp router-id loopback0

# 接口启用 LDP
interface GigabitEthernet0/0
 mpls ip
 mpls label protocol ldp

# 配置 LDP Hello 间隔
interface GigabitEthernet0/0
 mpls ldp hello-interval 5
 mpls ldp holdtime 15
\`\`\`

## 4. MPLS VPN

### 4.1 MPLS VPN 架构

MPLS VPN 通过两层标签实现用户隔离：

| 层次 | 标签 | 说明 |
|------|------|------|
| 外层标签 (Transport Label) | LDP 分发 | 用于公网转发 |
| 内层标签 (VPN Label) | MP-BGP 分发 | 用于 VPN 路由区分 |

\`\`\`mermaid
flowchart TD
    A[CE1] -->|IP| B[PE1]
    B -->|VPN Label| C[P Router]
    C -->|Transport + VPN| D[PE2]
    D -->|IP| E[CE2]
    B -.->|BGP VPNv4| D
\`\`\`

### 4.2 VRF 配置

\`\`\`bash
# 创建 VRF
ip vrf CUSTOMER_A
 rd 65001:100
 route-target both 65001:100

# 将接口绑定到 VRF
interface GigabitEthernet0/0
 ip vrf forwarding CUSTOMER_A
 ip address 192.168.1.1 255.255.255.0

# 配置 PE-CE 路由协议
router bgp 65001
 address-family ipv4 vrf CUSTOMER_A
  neighbor 192.168.1.2 remote-as 65002
  neighbor 192.168.1.2 activate
\`\`\`

## 5. MPLS 流量工程（TE）

### 5.1 流量工程概述

MPLS TE 允许网络管理员精确控制数据流的路径，优化资源利用。

**TE 核心组件：**

| 组件 | 说明 |
|------|------|
| RSVP-TE | 资源预留协议，用于建立隧道 |
| ISIS-TE | 扩展 ISIS，支持 TE 属性 |
| OSPF-TE | 扩展 OSPF，支持 TE 属性 |
| CSPF | 约束最短路径优先算法 |

### 5.2 RSVP-TE 配置

\`\`\`bash
# 全局启用 TE
mpls traffic-eng tunnels

# 接口启用 TE
interface GigabitEthernet0/0
 mpls traffic-eng tunnels
 ip rsvp bandwidth 100000 100000

# 创建隧道
interface Tunnel1
 ip unnumbered Loopback0
 tunnel destination 10.0.0.4
 tunnel mode mpls traffic-eng
 tunnel mpls traffic-eng path-option 1 dynamic
 tunnel mpls traffic-eng bandwidth 10000
\`\`\`

### 5.3 TE 隧道拓扑

\`\`\`mermaid
graph LR
    A[PE1] -->|TE Tunnel| B[P1]
    B -->|TE Tunnel| C[P2]
    C -->|TE Tunnel| D[PE2]
    A -->|Backup| E[P3]
    E -->|Backup| D
\`\`\`

## 6. MPLS QoS

### 6.1 MPLS QoS 模型

MPLS 通过 EXP 位实现 QoS：

| EXP 值 | 名称 | 用途 |
|--------|------|------|
| 0 | Best Effort | 普通业务 |
| 1 | Priority | 低优先级业务 |
| 2 | Immediate | 语音业务 |
| 3 | Flash Override | 视频业务 |
| 4 | Flash | 关键业务 |
| 5 | Critical | 重要业务 |
| 6 | Internetwork Control | 网络控制 |
| 7 | Network Control | 控制平面 |

## 7. MPLS 故障排查

### 7.1 常用命令

\`\`\`bash
# 查看 MPLS 表
show mpls forwarding-table

# 查看 LDP 邻居
show mpls ldp neighbor

# 查看 LDP 数据库
show mpls ldp bindings

# 查看 TE 隧道
show mpls traffic-eng tunnel

# 查看标签转发信息
show mpls interface

# 查看 VRF
show ip vrf
\`\`\`

### 7.2 常见问题

| 问题 | 原因 | 解决方法 |
|------|------|---------|
| LDP 邻居无法建立 | 标签空间冲突 | 检查 router-id |
| LSP 无法建立 | RSVP 资源不足 | 调整带宽参数 |
| VPN 无法互通 | VRF 配置错误 | 检查 RD/RT |
| 标签无法分发 | LDP 会话中断 | 检查 TCP 179 端口 |
| QoS 不生效 | EXP 位未映射 | 检查 qos map |

## 8. 总结

MPLS 是现代网络的重要技术，它提供了快速转发、流量工程、VPN 支持和 QoS 保障等强大功能。

**核心知识点回顾：**
- MPLS 位于 2.5 层，使用短标签加速转发
- 标签操作包括 Push、Swap、Pop
- LDP 用于标签分发，RSVP-TE 用于流量工程
- MPLS VPN 使用两层标签实现用户隔离
- EXP 位用于 QoS 标记`
  },
  {
    id: "linux-ops",
    title: "Linux 运维基础",
    category: "Linux运维",
    tags: ["Linux", "运维", "Shell", "系统管理", "网络配置"],
    updateTime: "2026-06-08",
    content: `# Linux 运维基础

> Linux 是服务器领域最流行的操作系统。本文档涵盖日常运维中常用的命令、系统管理和网络配置等核心知识。

## 1. Linux 基础命令

### 1.1 文件与目录操作

| 命令 | 功能 | 示例 |
|------|------|------|
| \`ls\` | 列出目录内容 | \`ls -lah /home\` |
| \`cd\` | 切换目录 | \`cd /var/log\` |
| \`pwd\` | 显示当前目录 | \`pwd\` |
| \`mkdir\` | 创建目录 | \`mkdir -p /data/app\` |
| \`rm\` | 删除文件/目录 | \`rm -rf /tmp/cache\` |
| \`cp\` | 复制文件 | \`cp -r /src /dest\` |
| \`mv\` | 移动/重命名 | \`mv old.txt new.txt\` |
| \`find\` | 查找文件 | \`find / -name "*.log"\` |

**常用选项说明：**

\`\`\`bash
# ls 常用选项
-l      # 详细信息
-a      # 显示隐藏文件
-h      # 人类可读格式
-t      # 按修改时间排序
-r      # 逆序排列
-i      # 显示 inode 号

# 示例
ls -lha /var/log
ls -lt --color=auto
\`\`\`

### 1.2 文件内容查看

| 命令 | 功能 | 适用场景 |
|------|------|---------|
| \`cat\` | 查看全文 | 小文件 |
| \`head\` | 查看开头 | 日志头部 |
| \`tail\` | 查看结尾 | 实时日志 |
| \`less\` | 分页查看 | 大文件 |
| \`grep\` | 搜索内容 | 日志分析 |
| \`wc\` | 统计行数 | 计数统计 |

\`\`\`bash
# 实时跟踪日志
tail -f /var/log/nginx/error.log

# 搜索关键词
grep -i "error" /var/log/app.log

# 统计行数
wc -l /var/log/access.log
\`\`\`

### 1.3 文本处理

\`\`\`bash
# 管道操作
cat access.log | grep "404" | wc -l

# 排序
sort -k2 -t',' data.csv

# 去重统计
cat access.log | cut -d' ' -f1 | sort | uniq -c | sort -nr

# 替换
sed -i 's/old/new/g' file.txt

# 格式化输出
awk '{print $1, $NF}' access.log
\`\`\`

### 1.4 压缩与归档

\`\`\`bash
# tar + gzip
tar -czvf backup.tar.gz /data
tar -xzvf backup.tar.gz

# tar + bzip2（压缩率更高）
tar -cjvf backup.tar.bz2 /data

# zip 压缩
zip -r backup.zip /data
unzip backup.zip
\`\`\`

## 2. 用户与权限管理

### 2.1 用户操作

\`\`\`bash
# 创建用户
useradd -m -s /bin/bash username
useradd -m -G sudo,wheel username

# 设置密码
passwd username

# 修改用户信息
usermod -aG docker username

# 删除用户
userdel -r username

# 查看用户信息
id username
whoami
\`\`\`

### 2.2 文件权限

\`\`\`mermaid
graph LR
    A[文件权限] --> B[所有者 rwx]
    A --> C[组用户 rwx]
    A --> D[其他用户 rwx]
    B --> E[r=4 w=2 x=1]
\`\`\`

**权限数值：**

| 权限 | 数值 | 说明 |
|------|------|------|
| \`rwx\` | 7 | 读+写+执行 |
| \`rw-\` | 6 | 读+写 |
| \`r-x\` | 5 | 读+执行 |
| \`r--\` | 4 | 只读 |

\`\`\`bash
# 修改权限
chmod 755 script.sh
chmod u+x script.sh

# 修改所有者
chown user:group file.txt
chown -R user:group /data
\`\`\`

## 3. 进程与服务管理

### 3.1 进程管理

\`\`\`bash
# 查看进程
ps aux                 # 详细列表
ps -ef                 # 完整格式
top                    # 动态监控

# 查找进程
ps aux | grep nginx
pgrep -f "python"

# 终止进程
kill PID               # 正常终止
kill -9 PID            # 强制终止
killall nginx          # 按名称终止

# 后台运行
nohup command > output.log 2>&1 &
\`\`\`

### 3.2 服务管理（systemd）

\`\`\`bash
# systemctl 管理服务
systemctl start nginx
systemctl stop nginx
systemctl restart nginx
systemctl status nginx

# 服务开机启动
systemctl enable nginx
systemctl disable nginx

# 服务日志
journalctl -u nginx
journalctl -u nginx -f
\`\`\`

### 3.3 进程监控公式

$$
CPU 使用率 = \\frac{CPU 时间}{总时间} \\times 100\\%
$$

$$
内存使用率 = \\frac{已用内存}{总内存} \\times 100\\%
$$

## 4. 网络管理

### 4.1 网络配置

\`\`\`bash
# 查看 IP 地址
ip addr show

# 配置 IP（临时）
ip addr add 192.168.1.100/24 dev eth0

# 配置路由
ip route show
ip route add default via 192.168.1.1

# 网络诊断
ping -c 4 8.8.8.8
traceroute -I 8.8.8.8
\`\`\`

### 4.2 端口与服务

\`\`\`bash
# 查看监听端口
ss -tlnp
netstat -tlnp
lsof -i :80

# 查看网络连接
ss -tn
\`\`\`

### 4.3 防火墙（firewalld）

\`\`\`bash
# 区域管理
firewall-cmd --list-all

# 开放端口
firewall-cmd --add-port=80/tcp --permanent
firewall-cmd --add-service=http --permanent

# 重新加载配置
firewall-cmd --reload
\`\`\`

### 4.4 网络拓扑图

\`\`\`mermaid
graph TD
    A[Internet] -->|WAN| B[防火墙]
    B -->|DMZ| C[Web Server]
    B -->|LAN| D[核心交换机]
    D --> E[应用服务器]
    D --> F[数据库服务器]
\`\`\`

## 5. 软件包管理

### 5.1 RPM/YUM（CentOS/RHEL）

\`\`\`bash
# 安装软件
yum install nginx

# 更新软件
yum update nginx

# 搜索软件
yum search nginx

# 清理缓存
yum clean all
\`\`\`

### 5.2 APT（Debian/Ubuntu）

\`\`\`bash
# 安装软件
apt update
apt install nginx

# 更新系统
apt upgrade

# 清理
apt autoremove
apt clean
\`\`\`

## 6. 磁盘与存储

### 6.1 磁盘管理

\`\`\`bash
# 查看磁盘使用
df -h

# 查看目录大小
du -sh /var/log
du -h --max-depth=1 /home

# 磁盘分区
fdisk /dev/sdb

# 格式化
mkfs.ext4 /dev/sdb1

# 挂载
mount /dev/sdb1 /data
\`\`\`

### 6.2 逻辑卷管理（LVM）

\`\`\`bash
# 创建物理卷
pvcreate /dev/sdb1

# 创建卷组
vgcreate vg_data /dev/sdb1

# 创建逻辑卷
lvcreate -L 100G -n lv_app vg_data

# 扩展逻辑卷
lvextend -L +50G /dev/vg_data/lv_app
resize2fs /dev/vg_data/lv_app
\`\`\`

## 7. 日志管理

### 7.1 系统日志

| 日志文件 | 内容 |
|---------|------|
| \`/var/log/messages\` | 系统主要日志 |
| \`/var/log/secure\` | 安全相关日志 |
| \`/var/log/boot.log\` | 启动日志 |
| \`/var/log/dmesg\` | 内核日志 |
| \`/var/log/cron\` | 计划任务日志 |

### 7.2 日志轮转（logrotate）

\`\`\`bash
# 示例配置
/var/log/nginx/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0640 nginx nginx
}
\`\`\`

### 7.3 日志分析命令

\`\`\`bash
# 统计访问量
cat access.log | wc -l

# 独立 IP 数
awk '{print $1}' access.log | sort | uniq | wc -l

# 热门页面
awk '{print $7}' access.log | sort | uniq -c | sort -nr | head -10

# 状态码统计
awk '{print $9}' access.log | sort | uniq -c
\`\`\`

## 8. 系统监控

### 8.1 常用监控指标

| 指标 | 告警阈值 | 说明 |
|------|---------|------|
| CPU 使用率 | > 80% | 持续高负载 |
| 内存使用率 | > 85% | 可能导致 OOM |
| 磁盘使用率 | > 90% | 空间不足 |
| 负载平均值 | > CPU 核心数 | 系统过载 |

### 8.2 监控脚本示例

\`\`\`bash
#!/bin/bash
# 系统监控脚本

DATE=$(date +"%Y-%m-%d %H:%M:%S")
LOAD=$(uptime | awk -F'load average:' '{print $2}')
CPU=$(top -bn1 | grep "Cpu(s)" | awk '{print $2}')
MEM_TOTAL=$(free -m | awk 'NR==2{print $2}')
MEM_USED=$(free -m | awk 'NR==2{print $3}')
DISK=$(df -h / | awk 'NR==2{print $5}')

echo "=== 系统状态报告 - $DATE ==="
echo "负载: $LOAD"
echo "CPU: $CPU%"
echo "内存: \${MEM_USED}MB / \${MEM_TOTAL}MB"
echo "磁盘: $DISK"

if [ $(echo "$CPU > 80" | bc) -eq 1 ]; then
    echo "[ALERT] CPU 使用率超过 80%"
fi
\`\`\`

## 9. 备份与恢复

### 9.1 备份策略

| 备份类型 | 频率 | 保留时间 |
|---------|------|---------|
| 全量备份 | 每周 | 4 周 |
| 增量备份 | 每天 | 7 天 |
| 实时备份 | 持续 | 按需 |

### 9.2 备份脚本

\`\`\`bash
#!/bin/bash
# 数据库备份脚本

DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="/backup/mysql"
RETENTION_DAYS=7

mkdir -p $BACKUP_DIR
mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --all-databases | gzip > $BACKUP_DIR/full_$DATE.sql.gz
find $BACKUP_DIR -name "*.sql.gz" -mtime +$RETENTION_DAYS -delete
\`\`\`

## 10. 常见问题排查

### 10.1 性能问题

\`\`\`bash
# CPU 高排查
top
ps aux --sort=-%cpu | head
strace -p PID

# 内存高排查
free -h
ps aux --sort=-%mem | head

# 磁盘 I/O 高排查
iostat -x 1
iotop
\`\`\`

### 10.2 服务故障排查流程

\`\`\`mermaid
flowchart TD
    A[服务无法访问] --> B{进程是否运行?}
    B -->|否| C[检查进程状态]
    B -->|是| D[检查端口监听]
    C --> C1[systemctl status]
    C1 --> C2[查看日志]
    D --> D1[netstat/ss]
    D1 --> D2[检查防火墙]
\`\`\`

## 11. 总结

Linux 运维需要掌握大量命令和工具，本文涵盖了日常工作中最常用的知识点。

**核心命令速查：**

| 分类 | 命令 |
|------|------|
| 文件 | ls, cd, cp, mv, rm, chmod, chown |
| 文本 | cat, grep, awk, sed, sort, uniq |
| 进程 | ps, top, kill, systemctl |
| 网络 | ip, ping, ss, netstat, firewall-cmd |
| 磁盘 | df, du, fdisk, mount, lvm |
| 日志 | tail, less, grep, journalctl |
| 包管理 | yum, apt, rpm, dpkg |`
  }
];
