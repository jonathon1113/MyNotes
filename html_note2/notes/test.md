---
id: test
title: "Z、使用示例"
category: "Z、使用示例"
tags: [示例]
updateTime: 2026-06-08
---

# 常用的使用格式的示例

## Z.1、checkbox 任务列表

-   \[ \] **office站点**：设计-设计站点-站点管理
-   \[x\] **设备**：准入设备agg1和agg2设备
-   \[ \] **用户**：删除user01、user02
-   \[ \] **认证授权**：认证规则（修改参数）-授权规则（删除规则）
-   \[ \] **页面管理设置**：portal页面-修改为其他选项
-   123456
-   Cq158247

1.  将截图的软件从本机拷贝到远程电脑，设置为习惯的模式。F1截图、ctrl+F12激活面板、设置目录等
2.  设置Mobax的设置，ctrl+s保存、ctrl+v 粘贴、多行提示、关闭最后一个标签和不退出等、

## Z.2、代码块

```
# jjjj
HCIE@system.com.ccq 
Security@123
```

## Z.3、图片

```markdown
![图片描述](image/IMG_5804.jpg)
<img src="image/-IMG_5804.jpg" alt="IMG_5804.jpg" style="zoom:100%; float:left" />
```

## Z.4、引用

> OSPF（Open Shortest Path First）是一种广泛应用于

## Z.5、表格

| 区域类型 | 说明 | 用途 |
| --- | --- | --- |
| Backbone Area (Area 0) | **骨干区域** | 所有区域必须连接骨干区域，用于汇总路由 |
| Standard Area | 标准区域 | 接收所有类型的 LSA |
| Stub Area | 末节区域 | 不接收外部路由（Type-5 LSA） |
| Totally Stubby Area | 完全末节区域 | 不接收外部和汇总路由 |
| NSSA | 次末节区域 | 允许注入少量外部路由 |

## Z.6、时序图

```mermaid
graph LR
    A[PE1] -->|TE Tunnel| B[P1]
    B -->|TE Tunnel| C[P2]
    C -->|TE Tunnel| D[PE2]
    A -->|Backup| E[P3]
    E -->|Backup| D
```

```mermaid
flowchart TD
    A[CE1] -->|IP| B[PE1]
    B -->|VPN Label| C[P Router]
    C -->|Transport + VPN| D[PE2]
    D -->|IP| E[CE2]
    B -.->|BGP VPNv4| D
```

## Z.7、超链接

[解法连接](http://learning.yutianedu.com/#/login)

## Z.8、删除线

~如果26号依然没有测试完，可以继续测试~

```markdown
**粗体文字**
*斜体文字*
***粗斜体***
~~删除线~~
```

## Z.9、标记

==测试==标记
