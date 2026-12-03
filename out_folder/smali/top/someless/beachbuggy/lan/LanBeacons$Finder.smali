.class public final Ltop/someless/beachbuggy/lan/LanBeacons$Finder;
.super Ljava/lang/Object;
.source "LanBeacons.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Ltop/someless/beachbuggy/lan/LanBeacons;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x19
    name = "Finder"
.end annotation

.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;
    }
.end annotation


# instance fields
.field private final beaconPort:I

.field private final found:Ljava/util/Map;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/Map<",
            "Ljava/lang/String;",
            "Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;",
            ">;"
        }
    .end annotation
.end field

.field private final keepFor:J

.field private final log:Ljava/util/function/Consumer;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;"
        }
    .end annotation
.end field

.field private socket:Ljava/nio/channels/DatagramChannel;


# direct methods
.method public static synthetic $r8$lambda$K5AC0lnQsvwZ01FhlljIyIUHYXg(Ltop/someless/beachbuggy/lan/LanBeacons$Finder;Ljava/nio/channels/DatagramChannel;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->lambda$start$0(Ljava/nio/channels/DatagramChannel;)V

    return-void
.end method

.method public constructor <init>(IJLjava/util/function/Consumer;)V
    .locals 1
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(IJ",
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;)V"
        }
    .end annotation

    .line 166
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 153
    new-instance v0, Ljava/util/LinkedHashMap;

    invoke-direct {v0}, Ljava/util/LinkedHashMap;-><init>()V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->found:Ljava/util/Map;

    .line 167
    iput p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->beaconPort:I

    .line 168
    iput-wide p2, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->keepFor:J

    .line 169
    iput-object p4, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->log:Ljava/util/function/Consumer;

    return-void
.end method

.method private declared-synchronized heard(Ljava/nio/channels/DatagramChannel;[BLjava/net/InetAddress;)V
    .locals 3

    monitor-enter p0

    .line 243
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->socket:Ljava/nio/channels/DatagramChannel;
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    if-eq p1, v0, :cond_0

    monitor-exit p0

    return-void

    .line 246
    :cond_0
    :try_start_1
    new-instance p1, Lorg/json/JSONObject;

    new-instance v0, Ljava/lang/String;

    sget-object v1, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-direct {v0, p2, v1}, Ljava/lang/String;-><init>([BLjava/nio/charset/Charset;)V

    invoke-direct {p1, v0}, Lorg/json/JSONObject;-><init>(Ljava/lang/String;)V
    :try_end_1
    .catch Lorg/json/JSONException; {:try_start_1 .. :try_end_1} :catch_1
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    .line 250
    :try_start_2
    const-string p2, "port"

    invoke-virtual {p1, p2}, Lorg/json/JSONObject;->opt(Ljava/lang/String;)Ljava/lang/Object;

    move-result-object p2

    .line 251
    const-string v0, "lan"

    const-string v1, "bbr"

    invoke-virtual {p1, v1}, Lorg/json/JSONObject;->opt(Ljava/lang/String;)Ljava/lang/Object;

    move-result-object v1

    invoke-virtual {v0, v1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result v0

    if-eqz v0, :cond_2

    const-string v0, "v"

    invoke-virtual {p1, v0}, Lorg/json/JSONObject;->opt(Ljava/lang/String;)Ljava/lang/Object;

    move-result-object v0

    const-wide/high16 v1, 0x3ff0000000000000L    # 1.0

    invoke-static {v0, v1, v2}, Ltop/someless/beachbuggy/lan/LanBeacons;->-$$Nest$smisNumber(Ljava/lang/Object;D)Z

    move-result v0

    if-eqz v0, :cond_2

    invoke-static {p2}, Ltop/someless/beachbuggy/lan/LanBeacons;->-$$Nest$smisInteger(Ljava/lang/Object;)Z

    move-result v0

    if-nez v0, :cond_1

    goto :goto_0

    .line 252
    :cond_1
    invoke-virtual {p3}, Ljava/net/InetAddress;->getHostAddress()Ljava/lang/String;

    move-result-object p3

    invoke-static {p3}, Ltop/someless/beachbuggy/lan/LanBeacons;->plain(Ljava/lang/String;)Ljava/lang/String;

    move-result-object p3
    :try_end_2
    .catchall {:try_start_2 .. :try_end_2} :catchall_0

    .line 254
    :try_start_3
    const-string v0, "address"

    invoke-virtual {p1, v0, p3}, Lorg/json/JSONObject;->put(Ljava/lang/String;Ljava/lang/Object;)Lorg/json/JSONObject;
    :try_end_3
    .catch Lorg/json/JSONException; {:try_start_3 .. :try_end_3} :catch_0
    .catchall {:try_start_3 .. :try_end_3} :catchall_0

    .line 258
    :try_start_4
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->found:Ljava/util/Map;

    new-instance v1, Ljava/lang/StringBuilder;

    invoke-direct {v1}, Ljava/lang/StringBuilder;-><init>()V

    invoke-virtual {v1, p3}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object p3

    const-string v1, ":"

    invoke-virtual {p3, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object p3

    check-cast p2, Ljava/lang/Number;

    invoke-virtual {p2}, Ljava/lang/Number;->longValue()J

    move-result-wide v1

    invoke-virtual {p3, v1, v2}, Ljava/lang/StringBuilder;->append(J)Ljava/lang/StringBuilder;

    move-result-object p2

    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object p2

    new-instance p3, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;

    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide v1

    invoke-direct {p3, v1, v2, p1}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;-><init>(JLorg/json/JSONObject;)V

    invoke-interface {v0, p2, p3}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;
    :try_end_4
    .catchall {:try_start_4 .. :try_end_4} :catchall_0

    .line 259
    monitor-exit p0

    return-void

    .line 256
    :catch_0
    monitor-exit p0

    return-void

    .line 251
    :cond_2
    :goto_0
    monitor-exit p0

    return-void

    .line 248
    :catch_1
    monitor-exit p0

    return-void

    :catchall_0
    move-exception p1

    :try_start_5
    monitor-exit p0
    :try_end_5
    .catchall {:try_start_5 .. :try_end_5} :catchall_0

    throw p1
.end method

.method private synthetic lambda$start$0(Ljava/nio/channels/DatagramChannel;)V
    .locals 0

    .line 186
    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->listen(Ljava/nio/channels/DatagramChannel;)V

    return-void
.end method

.method private listen(Ljava/nio/channels/DatagramChannel;)V
    .locals 5

    const/16 v0, 0x4b1

    .line 220
    invoke-static {v0}, Ljava/nio/ByteBuffer;->allocate(I)Ljava/nio/ByteBuffer;

    move-result-object v0

    .line 221
    :cond_0
    :goto_0
    invoke-virtual {p1}, Ljava/nio/channels/DatagramChannel;->isOpen()Z

    move-result v1

    if-eqz v1, :cond_1

    .line 222
    invoke-virtual {v0}, Ljava/nio/ByteBuffer;->clear()Ljava/nio/Buffer;

    .line 225
    :try_start_0
    invoke-virtual {p1, v0}, Ljava/nio/channels/DatagramChannel;->receive(Ljava/nio/ByteBuffer;)Ljava/net/SocketAddress;

    move-result-object v1
    :try_end_0
    .catch Ljava/nio/channels/ClosedChannelException; {:try_start_0 .. :try_end_0} :catch_1
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0

    .line 233
    invoke-virtual {v0}, Ljava/nio/ByteBuffer;->flip()Ljava/nio/Buffer;

    .line 234
    instance-of v2, v1, Ljava/net/InetSocketAddress;

    if-eqz v2, :cond_0

    invoke-virtual {v0}, Ljava/nio/ByteBuffer;->remaining()I

    move-result v2

    const/16 v3, 0x4b0

    if-gt v2, v3, :cond_0

    .line 235
    invoke-virtual {v0}, Ljava/nio/ByteBuffer;->remaining()I

    move-result v2

    new-array v2, v2, [B

    .line 236
    invoke-virtual {v0, v2}, Ljava/nio/ByteBuffer;->get([B)Ljava/nio/ByteBuffer;

    .line 237
    check-cast v1, Ljava/net/InetSocketAddress;

    invoke-virtual {v1}, Ljava/net/InetSocketAddress;->getAddress()Ljava/net/InetAddress;

    move-result-object v1

    invoke-direct {p0, p1, v2, v1}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->heard(Ljava/nio/channels/DatagramChannel;[BLjava/net/InetAddress;)V

    goto :goto_0

    :catch_0
    move-exception v1

    .line 229
    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->log:Ljava/util/function/Consumer;

    new-instance v3, Ljava/lang/StringBuilder;

    const-string v4, "lan: finder: "

    invoke-direct {v3, v4}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {v1}, Ljava/io/IOException;->getMessage()Ljava/lang/String;

    move-result-object v1

    invoke-virtual {v3, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v1

    invoke-virtual {v1}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v1

    invoke-interface {v2, v1}, Ljava/util/function/Consumer;->accept(Ljava/lang/Object;)V

    .line 230
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->pause()V

    goto :goto_0

    :catch_1
    :cond_1
    return-void
.end method

.method private static pause()V
    .locals 2

    const-wide/16 v0, 0x64

    .line 263
    :try_start_0
    invoke-static {v0, v1}, Ljava/lang/Thread;->sleep(J)V
    :try_end_0
    .catch Ljava/lang/InterruptedException; {:try_start_0 .. :try_end_0} :catch_0

    return-void

    .line 265
    :catch_0
    invoke-static {}, Ljava/lang/Thread;->currentThread()Ljava/lang/Thread;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/Thread;->interrupt()V

    return-void
.end method


# virtual methods
.method public declared-synchronized games()Ljava/util/List;
    .locals 9
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "()",
            "Ljava/util/List<",
            "Lorg/json/JSONObject;",
            ">;"
        }
    .end annotation

    monitor-enter p0

    .line 209
    :try_start_0
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide v0

    .line 210
    new-instance v2, Ljava/util/ArrayList;

    invoke-direct {v2}, Ljava/util/ArrayList;-><init>()V

    .line 211
    iget-object v3, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->found:Ljava/util/Map;

    invoke-interface {v3}, Ljava/util/Map;->values()Ljava/util/Collection;

    move-result-object v3

    invoke-interface {v3}, Ljava/util/Collection;->iterator()Ljava/util/Iterator;

    move-result-object v3

    :goto_0
    invoke-interface {v3}, Ljava/util/Iterator;->hasNext()Z

    move-result v4

    if-eqz v4, :cond_1

    .line 212
    invoke-interface {v3}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    move-result-object v4

    check-cast v4, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;

    .line 213
    iget-wide v5, v4, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;->at:J

    sub-long v5, v0, v5

    iget-wide v7, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->keepFor:J

    cmp-long v5, v5, v7

    if-lez v5, :cond_0

    invoke-interface {v3}, Ljava/util/Iterator;->remove()V

    goto :goto_0

    .line 214
    :cond_0
    iget-object v4, v4, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;->game:Lorg/json/JSONObject;

    invoke-interface {v2, v4}, Ljava/util/List;->add(Ljava/lang/Object;)Z
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    goto :goto_0

    .line 216
    :cond_1
    monitor-exit p0

    return-object v2

    :catchall_0
    move-exception v0

    :try_start_1
    monitor-exit p0
    :try_end_1
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    throw v0
.end method

.method public declared-synchronized running()Z
    .locals 1

    monitor-enter p0

    .line 204
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->socket:Ljava/nio/channels/DatagramChannel;
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    if-eqz v0, :cond_0

    const/4 v0, 0x1

    goto :goto_0

    :cond_0
    const/4 v0, 0x0

    :goto_0
    monitor-exit p0

    return v0

    :catchall_0
    move-exception v0

    :try_start_1
    monitor-exit p0
    :try_end_1
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    throw v0
.end method

.method public declared-synchronized start()V
    .locals 5
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/io/IOException;
        }
    .end annotation

    monitor-enter p0

    .line 174
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->socket:Ljava/nio/channels/DatagramChannel;
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    if-eqz v0, :cond_0

    monitor-exit p0

    return-void

    .line 175
    :cond_0
    :try_start_1
    sget-object v0, Ljava/net/StandardProtocolFamily;->INET:Ljava/net/StandardProtocolFamily;

    invoke-static {v0}, Ljava/nio/channels/DatagramChannel;->open(Ljava/net/ProtocolFamily;)Ljava/nio/channels/DatagramChannel;

    move-result-object v0
    :try_end_1
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    .line 178
    :try_start_2
    sget-object v1, Ljava/net/StandardSocketOptions;->SO_REUSEADDR:Ljava/net/SocketOption;

    const/4 v2, 0x1

    invoke-static {v2}, Ljava/lang/Boolean;->valueOf(Z)Ljava/lang/Boolean;

    move-result-object v3

    invoke-virtual {v0, v1, v3}, Ljava/nio/channels/DatagramChannel;->setOption(Ljava/net/SocketOption;Ljava/lang/Object;)Ljava/nio/channels/DatagramChannel;

    .line 179
    sget-object v1, Ljava/net/StandardSocketOptions;->SO_BROADCAST:Ljava/net/SocketOption;

    invoke-static {v2}, Ljava/lang/Boolean;->valueOf(Z)Ljava/lang/Boolean;

    move-result-object v3

    invoke-virtual {v0, v1, v3}, Ljava/nio/channels/DatagramChannel;->setOption(Ljava/net/SocketOption;Ljava/lang/Object;)Ljava/nio/channels/DatagramChannel;

    .line 180
    new-instance v1, Ljava/net/InetSocketAddress;

    invoke-static {}, Ltop/someless/beachbuggy/lan/LanBeacons;->-$$Nest$smanyIpv4()Ljava/net/InetAddress;

    move-result-object v3

    iget v4, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->beaconPort:I

    invoke-direct {v1, v3, v4}, Ljava/net/InetSocketAddress;-><init>(Ljava/net/InetAddress;I)V

    invoke-virtual {v0, v1}, Ljava/nio/channels/DatagramChannel;->bind(Ljava/net/SocketAddress;)Ljava/nio/channels/DatagramChannel;
    :try_end_2
    .catch Ljava/io/IOException; {:try_start_2 .. :try_end_2} :catch_0
    .catchall {:try_start_2 .. :try_end_2} :catchall_0

    .line 185
    :try_start_3
    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->socket:Ljava/nio/channels/DatagramChannel;

    .line 186
    new-instance v1, Ljava/lang/Thread;

    new-instance v3, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;

    invoke-direct {v3, p0, v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;-><init>(Ltop/someless/beachbuggy/lan/LanBeacons$Finder;Ljava/nio/channels/DatagramChannel;)V

    const-string v0, "lan-finder"

    invoke-direct {v1, v3, v0}, Ljava/lang/Thread;-><init>(Ljava/lang/Runnable;Ljava/lang/String;)V

    .line 187
    invoke-virtual {v1, v2}, Ljava/lang/Thread;->setDaemon(Z)V

    .line 188
    invoke-virtual {v1}, Ljava/lang/Thread;->start()V
    :try_end_3
    .catchall {:try_start_3 .. :try_end_3} :catchall_0

    .line 189
    monitor-exit p0

    return-void

    :catch_0
    move-exception v1

    .line 182
    :try_start_4
    invoke-virtual {v0}, Ljava/nio/channels/DatagramChannel;->close()V

    .line 183
    throw v1

    :catchall_0
    move-exception v0

    monitor-exit p0
    :try_end_4
    .catchall {:try_start_4 .. :try_end_4} :catchall_0

    throw v0
.end method

.method public declared-synchronized stop()V
    .locals 1

    monitor-enter p0

    .line 192
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->socket:Ljava/nio/channels/DatagramChannel;
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    if-eqz v0, :cond_0

    .line 194
    :try_start_1
    invoke-virtual {v0}, Ljava/nio/channels/DatagramChannel;->close()V
    :try_end_1
    .catch Ljava/io/IOException; {:try_start_1 .. :try_end_1} :catch_0
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    :catch_0
    :cond_0
    const/4 v0, 0x0

    .line 199
    :try_start_2
    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->socket:Ljava/nio/channels/DatagramChannel;

    .line 200
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->found:Ljava/util/Map;

    invoke-interface {v0}, Ljava/util/Map;->clear()V
    :try_end_2
    .catchall {:try_start_2 .. :try_end_2} :catchall_0

    .line 201
    monitor-exit p0

    return-void

    :catchall_0
    move-exception v0

    :try_start_3
    monitor-exit p0
    :try_end_3
    .catchall {:try_start_3 .. :try_end_3} :catchall_0

    throw v0
.end method
