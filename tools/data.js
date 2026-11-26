/**
 * 知识库笔记数据 —— 【自动生成，请勿手工修改】
 *
 * 由 tools\sync-data.ps1 从 notes\*.md 生成。
 * 日常维护请直接编辑 notes\ 目录下的 .md 文件，然后重新运行本脚本。
 *
 * 说明：正常通过 httpd_server\server.bat 启动时，前端直接读取 notes\*.md，
 *       本文件仅用于「双击 index.html（file:// 协议）」的只读回落场景。
 */
const NOTES = [
  {
    id: "bgp",
    title: "bgp",
    category: "路由协议",
    tags: ["bgp"],
    updateTime: "2026-11-26",
    content: `
shdjhfdj

## 你好吗？

\\~~~markdown

fffff4646

\\~~~~

大嘎嘎
`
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
| 包管理 | yum, apt, rpm, dpkg |
`
  },
  {
    id: "ospf",
    title: "OSPF 路由议详解",
    category: "路由协议",
    tags: ["OSPF", "动态路由", "链路状态", "IGP"],
    updateTime: "2026-11-26",
    content: `
# OSPF 路由协议详解

### fffff

==test==

## ffff

> eeef
`
  },
  {
    id: "pass",
    title: "1、杀毒卸载",
    category: "一、常用Pass",
    tags: ["pass", "杀毒", "亚信"],
    updateTime: "2026-06-08",
    content: `
# 1.1、亚信杀毒常用密码

## ddd
`
  },
  {
    id: "pass2",
    title: "2、软联卸载",
    category: "一、常用Pass",
    tags: ["pass", "软联"],
    updateTime: "2026-06-08",
    content: `# 2.1、软联卸载常用密码
## 2.1、办公网
- [ ] **office站点**：设计-设计站点-站点管理
- [ ] **设备**：准入设备agg1和agg2设备
- [ ] **用户**：删除user01、user02
- [ ] **认证授权**：认证规则（修改参数）-授权规则（删除规则）
- [ ] **页面管理设置**：portal页面-修改为其他选项
- 123456
- Cq158247
## 2.2、其他网
\`\`\`
# jjjj
HCIE@system.com.ccq
Security@123
\`\`\`

- [ ] **office站点**：设计-设计站点-站点管理
- [ ] **设备**：准入设备agg1和agg2设备
- [ ] **用户**：删除user01、user02
- [ ] **认证授权**：认证规则（修改参数）-授权规则（删除规则）
- [ ] **页面管理设置**：portal页面-修改为其他选项


`
  },
  {
    id: "test",
    title: "Z、使用示例",
    category: "Z、使用示例",
    tags: ["示例"],
    updateTime: "2026-06-08",
    content: `
# 常用的使用格式的示例

## Z.1、checkbox 任务列表

-   \\[ \\] **office站点**：设计-设计站点-站点管理
-   \\[x\\] **设备**：准入设备agg1和agg2设备
-   \\[ \\] **用户**：删除user01、user02
-   \\[ \\] **认证授权**：认证规则（修改参数）-授权规则（删除规则）
-   \\[ \\] **页面管理设置**：portal页面-修改为其他选项
-   123456
-   Cq158247

1.  将截图的软件从本机拷贝到远程电脑，设置为习惯的模式。F1截图、ctrl+F12激活面板、设置目录等
2.  设置Mobax的设置，ctrl+s保存、ctrl+v 粘贴、多行提示、关闭最后一个标签和不退出等、

## Z.2、代码块

\`\`\`
# jjjj
HCIE@system.com.ccq 
Security@123
\`\`\`

## Z.3、图片

\`\`\`markdown
![图片描述](image/IMG_5804.jpg)
<img src="image/-IMG_5804.jpg" alt="IMG_5804.jpg" style="zoom:100%; float:left" />
\`\`\`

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

\`\`\`mermaid
graph LR
    A[PE1] -->|TE Tunnel| B[P1]
    B -->|TE Tunnel| C[P2]
    C -->|TE Tunnel| D[PE2]
    A -->|Backup| E[P3]
    E -->|Backup| D
\`\`\`

\`\`\`mermaid
flowchart TD
    A[CE1] -->|IP| B[PE1]
    B -->|VPN Label| C[P Router]
    C -->|Transport + VPN| D[PE2]
    D -->|IP| E[CE2]
    B -.->|BGP VPNv4| D
\`\`\`

## Z.7、超链接

[解法连接](http://learning.yutianedu.com/#/login)

## Z.8、删除线

~如果26号依然没有测试完，可以继续测试~

\`\`\`markdown
**粗体文字**
*斜体文字*
***粗斜体***
~~删除线~~
\`\`\`

## Z.9、标记

==测试==标记
`
  },
  {
    id: "tetset",
    title: "tetset",
    category: "E、test",
    tags: ["test"],
    updateTime: "2026-11-26",
    content: `
# dsagdg

### fdshsdfh

\`\`\`markdwon
ddgsg
\`\`\`
`
  }
];
