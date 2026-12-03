.class final Ltop/someless/beachbuggy/lan/LanHub$Hosting;
.super Lorg/java_websocket/server/WebSocketServer;
.source "LanHub.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Ltop/someless/beachbuggy/lan/LanHub;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x12
    name = "Hosting"
.end annotation


# instance fields
.field private volatile beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

.field private volatile failure:Ljava/io/IOException;

.field private final listening:Ljava/util/concurrent/CountDownLatch;

.field private final loop:Ljava/util/concurrent/ScheduledExecutorService;

.field private final players:Ljava/util/Map;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/Map<",
            "Ljava/lang/Long;",
            "Ltop/someless/beachbuggy/lan/LanHub$Player;",
            ">;"
        }
    .end annotation
.end field

.field port:I

.field private volatile server:Lorg/java_websocket/WebSocket;

.field private final serverTaken:Ljava/util/concurrent/atomic/AtomicReference;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/concurrent/atomic/AtomicReference<",
            "Lorg/java_websocket/WebSocket;",
            ">;"
        }
    .end annotation
.end field

.field final synthetic this$0:Ltop/someless/beachbuggy/lan/LanHub;

.field final token:Ljava/lang/String;


# direct methods
.method public static synthetic $r8$lambda$IWIkcH2VsZMt31rv2Hswqv0N198(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ljava/lang/Object;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onClose$9(Ljava/lang/Object;)V

    return-void
.end method

.method public static synthetic $r8$lambda$PHrhB0EB1e3UU6OAw9mCJWLA1rQ(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ljava/lang/Object;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onOpen$3(Ljava/lang/Object;)V

    return-void
.end method

.method public static synthetic $r8$lambda$Ydk1I0Vb36E2bd-S442ICHHS7Uk(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V
    .locals 0

    invoke-direct {p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onMessage$4(Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V

    return-void
.end method

.method public static synthetic $r8$lambda$dhWudo2ak626U6-QtCB0nuzRmSo(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;[B)V
    .locals 0

    invoke-direct {p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onMessage$7(Lorg/java_websocket/WebSocket;[B)V

    return-void
.end method

.method public static synthetic $r8$lambda$f82joLMHQTdf5hy8MEPTszoA5vA(Ltop/someless/beachbuggy/lan/LanHub$Hosting;)V
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$begin$1()V

    return-void
.end method

.method public static synthetic $r8$lambda$fYyBSgiO3mGu6xbKbu-fGJaee_4(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V
    .locals 0

    invoke-direct {p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onMessage$6(Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V

    return-void
.end method

.method public static synthetic $r8$lambda$fxOFreZ1VWUoIhoD3REMlfV-YOI(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;Ljava/lang/String;)V
    .locals 0

    invoke-direct {p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onMessage$5(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V

    return-void
.end method

.method public static synthetic $r8$lambda$qE8_yKaN-kVio65yqPiC3Rw7N-k(Ltop/someless/beachbuggy/lan/LanHub$Hosting;)V
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->ping()V

    return-void
.end method

.method public static synthetic $r8$lambda$qFSpB82a2-61vBxCwvGC8QPUdhw(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onOpen$2(Lorg/java_websocket/WebSocket;)V

    return-void
.end method

.method public static synthetic $r8$lambda$tgm-toquJonVFi13vvTBoxVuoW4(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ljava/lang/Runnable;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$post$10(Ljava/lang/Runnable;)V

    return-void
.end method

.method public static synthetic $r8$lambda$xrcP58AM2d5BQDKK_dFPhepzX3U(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->lambda$onClose$8(Lorg/java_websocket/WebSocket;)V

    return-void
.end method

.method constructor <init>(Ltop/someless/beachbuggy/lan/LanHub;ILjava/lang/String;)V
    .locals 3
    .annotation system Ldalvik/annotation/MethodParameters;
        accessFlags = {
            0x1010,
            0x0,
            0x0
        }
        names = {
            null,
            null,
            null
        }
    .end annotation

    .line 170
    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->this$0:Ltop/someless/beachbuggy/lan/LanHub;

    .line 171
    new-instance p1, Ljava/net/InetSocketAddress;

    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smanyIpv4()Ljava/net/InetAddress;

    move-result-object v0

    invoke-direct {p1, v0, p2}, Ljava/net/InetSocketAddress;-><init>(Ljava/net/InetAddress;I)V

    new-instance p2, Lorg/java_websocket/drafts/Draft_6455;

    .line 172
    invoke-static {}, Ljava/util/Collections;->emptyList()Ljava/util/List;

    move-result-object v0

    new-instance v1, Lorg/java_websocket/protocols/Protocol;

    const-string v2, ""

    invoke-direct {v1, v2}, Lorg/java_websocket/protocols/Protocol;-><init>(Ljava/lang/String;)V

    invoke-static {v1}, Ljava/util/Collections;->singletonList(Ljava/lang/Object;)Ljava/util/List;

    move-result-object v1

    const/high16 v2, 0x10000

    invoke-direct {p2, v0, v1, v2}, Lorg/java_websocket/drafts/Draft_6455;-><init>(Ljava/util/List;Ljava/util/List;I)V

    .line 171
    invoke-static {p2}, Ljava/util/Collections;->singletonList(Ljava/lang/Object;)Ljava/util/List;

    move-result-object p2

    invoke-direct {p0, p1, p2}, Lorg/java_websocket/server/WebSocketServer;-><init>(Ljava/net/InetSocketAddress;Ljava/util/List;)V

    .line 163
    new-instance p1, Ljava/util/concurrent/CountDownLatch;

    const/4 p2, 0x1

    invoke-direct {p1, p2}, Ljava/util/concurrent/CountDownLatch;-><init>(I)V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->listening:Ljava/util/concurrent/CountDownLatch;

    .line 167
    new-instance p1, Ljava/util/concurrent/atomic/AtomicReference;

    invoke-direct {p1}, Ljava/util/concurrent/atomic/AtomicReference;-><init>()V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverTaken:Ljava/util/concurrent/atomic/AtomicReference;

    .line 168
    new-instance p1, Ljava/util/concurrent/ConcurrentHashMap;

    invoke-direct {p1}, Ljava/util/concurrent/ConcurrentHashMap;-><init>()V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    .line 173
    iput-object p3, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->token:Ljava/lang/String;

    .line 174
    invoke-virtual {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->setReuseAddr(Z)V

    .line 175
    invoke-virtual {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->setTcpNoDelay(Z)V

    const/4 p1, 0x0

    .line 176
    invoke-virtual {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->setConnectionLostTimeout(I)V

    .line 177
    invoke-virtual {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->setDaemon(Z)V

    .line 178
    new-instance p1, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda9;

    invoke-direct {p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda9;-><init>()V

    invoke-static {p1}, Ljava/util/concurrent/Executors;->newSingleThreadScheduledExecutor(Ljava/util/concurrent/ThreadFactory;)Ljava/util/concurrent/ScheduledExecutorService;

    move-result-object p1

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->loop:Ljava/util/concurrent/ScheduledExecutorService;

    return-void
.end method

.method private control(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V
    .locals 1

    .line 446
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    if-ne p1, v0, :cond_3

    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    if-nez p1, :cond_0

    goto :goto_1

    .line 449
    :cond_0
    :try_start_0
    new-instance p1, Lorg/json/JSONObject;

    invoke-direct {p1, p2}, Lorg/json/JSONObject;-><init>(Ljava/lang/String;)V
    :try_end_0
    .catch Lorg/json/JSONException; {:try_start_0 .. :try_end_0} :catch_0

    .line 453
    const-string p2, "beacon"

    invoke-virtual {p1, p2}, Lorg/json/JSONObject;->has(Ljava/lang/String;)Z

    move-result v0

    if-nez v0, :cond_1

    goto :goto_1

    .line 454
    :cond_1
    invoke-virtual {p1, p2}, Lorg/json/JSONObject;->opt(Ljava/lang/String;)Ljava/lang/Object;

    move-result-object p1

    .line 455
    iget-object p2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    instance-of v0, p1, Lorg/json/JSONObject;

    if-eqz v0, :cond_2

    check-cast p1, Lorg/json/JSONObject;

    goto :goto_0

    :cond_2
    const/4 p1, 0x0

    :goto_0
    invoke-virtual {p2, p1}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->set(Lorg/json/JSONObject;)V

    :catch_0
    :cond_3
    :goto_1
    return-void
.end method

.method private fromPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;B[B)V
    .locals 7

    .line 378
    iget-wide v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    const-wide/16 v2, 0x0

    cmp-long v0, v0, v2

    if-eqz v0, :cond_0

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    iget-wide v1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    invoke-static {v1, v2}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v1

    invoke-interface {v0, v1}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    move-result-object v0

    if-ne v0, p1, :cond_0

    iget-wide v2, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    const/4 v5, 0x0

    array-length v6, p3

    move v1, p2

    move-object v4, p3

    invoke-static/range {v1 .. v6}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smframe(BJ[BII)[B

    move-result-object p1

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toServer([B)V

    :cond_0
    return-void
.end method

.method private fromServer(Lorg/java_websocket/WebSocket;[B)V
    .locals 8

    .line 393
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    if-ne p1, v0, :cond_8

    array-length p1, p2

    const/4 v0, 0x5

    if-ge p1, v0, :cond_0

    goto/16 :goto_4

    :cond_0
    const/4 p1, 0x0

    .line 394
    aget-byte v1, p2, p1

    const/4 v2, 0x2

    const/4 v3, 0x1

    if-eq v1, v2, :cond_6

    const/4 v4, 0x3

    if-ne v1, v4, :cond_1

    goto/16 :goto_3

    :cond_1
    const/4 v5, 0x4

    if-ne v1, v5, :cond_2

    .line 401
    array-length v5, p2

    const/4 v6, 0x7

    if-lt v5, v6, :cond_2

    .line 402
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    invoke-static {p2, v3}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smu32([BI)J

    move-result-wide v1

    invoke-static {v1, v2}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v1

    invoke-interface {p1, v1}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    move-result-object p1

    check-cast p1, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz p1, :cond_8

    .line 403
    iget-object p1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    aget-byte v0, p2, v0

    and-int/lit16 v0, v0, 0xff

    shl-int/lit8 v0, v0, 0x8

    const/4 v1, 0x6

    aget-byte v1, p2, v1

    and-int/lit16 v1, v1, 0xff

    or-int/2addr v0, v1

    new-instance v1, Ljava/lang/String;

    array-length v2, p2

    sub-int/2addr v2, v6

    sget-object v3, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-direct {v1, p2, v6, v2, v3}, Ljava/lang/String;-><init>([BIILjava/nio/charset/Charset;)V

    invoke-direct {p0, p1, v0, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->hangUp(Lorg/java_websocket/WebSocket;ILjava/lang/String;)V

    return-void

    :cond_2
    if-ne v1, v0, :cond_8

    .line 407
    aget-byte v0, p2, v2

    and-int/lit16 v0, v0, 0xff

    mul-int/lit8 v1, v0, 0x4

    add-int/2addr v1, v4

    .line 408
    array-length v2, p2

    invoke-static {v1, v2}, Ljava/lang/Math;->min(II)I

    move-result v1

    .line 409
    aget-byte v2, p2, v3

    if-ne v2, v4, :cond_3

    goto :goto_0

    :cond_3
    move v3, p1

    :goto_0
    if-eqz v3, :cond_4

    const/4 v2, 0x0

    goto :goto_1

    .line 410
    :cond_4
    new-instance v2, Ljava/lang/String;

    array-length v4, p2

    sub-int/2addr v4, v1

    sget-object v5, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-direct {v2, p2, v1, v4, v5}, Ljava/lang/String;-><init>([BIILjava/nio/charset/Charset;)V

    :goto_1
    if-ge p1, v0, :cond_8

    mul-int/lit8 v4, p1, 0x4

    add-int/lit8 v5, v4, 0x7

    .line 411
    array-length v6, p2

    if-gt v5, v6, :cond_8

    .line 412
    iget-object v5, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    add-int/lit8 v4, v4, 0x3

    invoke-static {p2, v4}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smu32([BI)J

    move-result-wide v6

    invoke-static {v6, v7}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v4

    invoke-interface {v5, v4}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    move-result-object v4

    check-cast v4, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz v3, :cond_5

    .line 413
    array-length v5, p2

    sub-int/2addr v5, v1

    invoke-direct {p0, v4, p2, v1, v5}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;[BII)V

    goto :goto_2

    .line 414
    :cond_5
    invoke-direct {p0, v4, v2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;Ljava/lang/String;)V

    :goto_2
    add-int/lit8 p1, p1, 0x1

    goto :goto_1

    .line 396
    :cond_6
    :goto_3
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    invoke-static {p2, v3}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smu32([BI)J

    move-result-wide v3

    invoke-static {v3, v4}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v3

    invoke-interface {p1, v3}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    move-result-object p1

    check-cast p1, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-ne v1, v2, :cond_7

    .line 397
    new-instance v1, Ljava/lang/String;

    array-length v2, p2

    sub-int/2addr v2, v0

    sget-object v3, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-direct {v1, p2, v0, v2, v3}, Ljava/lang/String;-><init>([BIILjava/nio/charset/Charset;)V

    invoke-direct {p0, p1, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;Ljava/lang/String;)V

    return-void

    .line 398
    :cond_7
    array-length v1, p2

    sub-int/2addr v1, v0

    invoke-direct {p0, p1, p2, v0, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;[BII)V

    :cond_8
    :goto_4
    return-void
.end method

.method private hangUp(Lorg/java_websocket/WebSocket;ILjava/lang/String;)V
    .locals 3

    const/16 v0, 0x3e8

    if-lt p2, v0, :cond_0

    const/16 v1, 0x3f6

    if-gt p2, v1, :cond_0

    const/16 v1, 0x3ec

    if-eq p2, v1, :cond_0

    const/16 v1, 0x3ed

    if-eq p2, v1, :cond_0

    const/16 v1, 0x3ee

    if-ne p2, v1, :cond_1

    :cond_0
    const/16 v1, 0xbb8

    if-lt p2, v1, :cond_2

    const/16 v1, 0x1387

    if-gt p2, v1, :cond_2

    .line 440
    :cond_1
    sget-object v1, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-virtual {p3, v1}, Ljava/lang/String;->getBytes(Ljava/nio/charset/Charset;)[B

    move-result-object v1

    array-length v1, v1

    const/16 v2, 0x7b

    if-gt v1, v2, :cond_2

    invoke-interface {p1, p2, p3}, Lorg/java_websocket/WebSocket;->close(ILjava/lang/String;)V

    return-void

    .line 441
    :cond_2
    invoke-interface {p1, v0}, Lorg/java_websocket/WebSocket;->close(I)V

    return-void
.end method

.method private synthetic lambda$begin$1()V
    .locals 1

    .line 206
    new-instance v0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda3;

    invoke-direct {v0, p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda3;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;)V

    invoke-direct {p0, v0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->safely(Ljava/lang/Runnable;)V

    return-void
.end method

.method static synthetic lambda$new$0(Ljava/lang/Runnable;)Ljava/lang/Thread;
    .locals 2

    .line 179
    new-instance v0, Ljava/lang/Thread;

    const-string v1, "lan-hub"

    invoke-direct {v0, p0, v1}, Ljava/lang/Thread;-><init>(Ljava/lang/Runnable;Ljava/lang/String;)V

    const/4 p0, 0x1

    .line 180
    invoke-virtual {v0, p0}, Ljava/lang/Thread;->setDaemon(Z)V

    return-object v0
.end method

.method private synthetic lambda$onClose$8(Lorg/java_websocket/WebSocket;)V
    .locals 0

    .line 303
    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverOut(Lorg/java_websocket/WebSocket;)V

    return-void
.end method

.method private synthetic lambda$onClose$9(Ljava/lang/Object;)V
    .locals 0

    .line 304
    check-cast p1, Ltop/someless/beachbuggy/lan/LanHub$Player;

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->playerOut(Ltop/someless/beachbuggy/lan/LanHub$Player;)V

    return-void
.end method

.method private synthetic lambda$onMessage$4(Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V
    .locals 1

    const/4 v0, 0x2

    .line 274
    invoke-direct {p0, p1, v0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->fromPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;B[B)V

    return-void
.end method

.method private synthetic lambda$onMessage$5(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V
    .locals 0

    .line 276
    invoke-direct {p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->control(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V

    return-void
.end method

.method private synthetic lambda$onMessage$6(Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V
    .locals 1

    const/4 v0, 0x3

    .line 288
    invoke-direct {p0, p1, v0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->fromPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;B[B)V

    return-void
.end method

.method private synthetic lambda$onMessage$7(Lorg/java_websocket/WebSocket;[B)V
    .locals 0

    .line 290
    invoke-direct {p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->fromServer(Lorg/java_websocket/WebSocket;[B)V

    return-void
.end method

.method private synthetic lambda$onOpen$2(Lorg/java_websocket/WebSocket;)V
    .locals 0

    .line 263
    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverIn(Lorg/java_websocket/WebSocket;)V

    return-void
.end method

.method private synthetic lambda$onOpen$3(Ljava/lang/Object;)V
    .locals 0

    .line 264
    check-cast p1, Ltop/someless/beachbuggy/lan/LanHub$Player;

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->playerIn(Ltop/someless/beachbuggy/lan/LanHub$Player;)V

    return-void
.end method

.method private synthetic lambda$post$10(Ljava/lang/Runnable;)V
    .locals 0

    .line 332
    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->safely(Ljava/lang/Runnable;)V

    return-void
.end method

.method private ping()V
    .locals 8

    .line 459
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide v0

    .line 460
    new-instance v2, Ljava/util/ArrayList;

    iget-object v3, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    invoke-interface {v3}, Ljava/util/Map;->values()Ljava/util/Collection;

    move-result-object v3

    invoke-direct {v2, v3}, Ljava/util/ArrayList;-><init>(Ljava/util/Collection;)V

    .line 461
    invoke-interface {v2}, Ljava/util/List;->iterator()Ljava/util/Iterator;

    move-result-object v2

    :catch_0
    :goto_0
    invoke-interface {v2}, Ljava/util/Iterator;->hasNext()Z

    move-result v3

    if-eqz v3, :cond_1

    invoke-interface {v2}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    move-result-object v3

    check-cast v3, Ltop/someless/beachbuggy/lan/LanHub$Player;

    .line 462
    iget-wide v4, v3, Ltop/someless/beachbuggy/lan/LanHub$Player;->heardAt:J

    sub-long v4, v0, v4

    const-wide/16 v6, 0x3a98

    cmp-long v4, v4, v6

    if-lez v4, :cond_0

    .line 463
    iget-object v3, v3, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    const/16 v4, 0x3ee

    const-string v5, "silent"

    invoke-interface {v3, v4, v5}, Lorg/java_websocket/WebSocket;->closeConnection(ILjava/lang/String;)V

    goto :goto_0

    .line 466
    :cond_0
    :try_start_0
    iget-object v3, v3, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    invoke-interface {v3}, Lorg/java_websocket/WebSocket;->sendPing()V
    :try_end_0
    .catch Lorg/java_websocket/exceptions/WebsocketNotConnectedException; {:try_start_0 .. :try_end_0} :catch_0

    goto :goto_0

    :cond_1
    return-void
.end method

.method private playerIn(Ltop/someless/beachbuggy/lan/LanHub$Player;)V
    .locals 8

    .line 361
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    if-nez v0, :cond_0

    .line 362
    iget-object p1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    const/16 v0, 0x3e9

    const-string v1, "host left"

    invoke-interface {p1, v0, v1}, Lorg/java_websocket/WebSocket;->close(ILjava/lang/String;)V

    return-void

    .line 365
    :cond_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->this$0:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-static {v0}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$fgetnextId(Ltop/someless/beachbuggy/lan/LanHub;)Ljava/util/concurrent/atomic/AtomicLong;

    move-result-object v0

    invoke-virtual {v0}, Ljava/util/concurrent/atomic/AtomicLong;->getAndIncrement()J

    move-result-wide v0

    iput-wide v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    .line 366
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    iget-wide v1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    invoke-static {v1, v2}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v1

    invoke-interface {v0, v1, p1}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;

    .line 367
    iget-object v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->address:Ljava/lang/String;

    sget-object v1, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-virtual {v0, v1}, Ljava/lang/String;->getBytes(Ljava/nio/charset/Charset;)[B

    move-result-object v5

    .line 368
    iget-wide v3, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    const/4 v6, 0x0

    array-length v7, v5

    const/4 v2, 0x1

    invoke-static/range {v2 .. v7}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smframe(BJ[BII)[B

    move-result-object p1

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toServer([B)V

    return-void
.end method

.method private playerOut(Ltop/someless/beachbuggy/lan/LanHub$Player;)V
    .locals 8

    .line 372
    iget-wide v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    const-wide/16 v2, 0x0

    cmp-long v0, v0, v2

    if-eqz v0, :cond_1

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    iget-wide v1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    invoke-static {v1, v2}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v1

    invoke-interface {v0, v1}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    move-result-object v0

    if-eq v0, p1, :cond_0

    goto :goto_0

    .line 373
    :cond_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    iget-wide v1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    invoke-static {v1, v2}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    move-result-object v1

    invoke-interface {v0, v1}, Ljava/util/Map;->remove(Ljava/lang/Object;)Ljava/lang/Object;

    .line 374
    iget-wide v3, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->id:J

    const/4 p1, 0x0

    new-array v5, p1, [B

    const/4 v6, 0x0

    const/4 v7, 0x0

    const/4 v2, 0x4

    invoke-static/range {v2 .. v7}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smframe(BJ[BII)[B

    move-result-object p1

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->toServer([B)V

    :cond_1
    :goto_0
    return-void
.end method

.method private post(Ljava/lang/Runnable;)V
    .locals 2

    .line 332
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->loop:Ljava/util/concurrent/ScheduledExecutorService;

    new-instance v1, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda2;

    invoke-direct {v1, p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda2;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ljava/lang/Runnable;)V

    invoke-interface {v0, v1}, Ljava/util/concurrent/ScheduledExecutorService;->execute(Ljava/lang/Runnable;)V
    :try_end_0
    .catch Ljava/util/concurrent/RejectedExecutionException; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    return-void
.end method

.method private safely(Ljava/lang/Runnable;)V
    .locals 3

    .line 340
    :try_start_0
    invoke-interface {p1}, Ljava/lang/Runnable;->run()V
    :try_end_0
    .catch Ljava/lang/RuntimeException; {:try_start_0 .. :try_end_0} :catch_0

    return-void

    :catch_0
    move-exception p1

    .line 342
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->this$0:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-static {v0}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$fgetlog(Ltop/someless/beachbuggy/lan/LanHub;)Ljava/util/function/Consumer;

    move-result-object v0

    new-instance v1, Ljava/lang/StringBuilder;

    const-string v2, "lan: hub: "

    invoke-direct {v1, v2}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {v1, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/Object;)Ljava/lang/StringBuilder;

    move-result-object p1

    invoke-virtual {p1}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object p1

    invoke-interface {v0, p1}, Ljava/util/function/Consumer;->accept(Ljava/lang/Object;)V

    return-void
.end method

.method private serverIn(Lorg/java_websocket/WebSocket;)V
    .locals 0

    .line 349
    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    return-void
.end method

.method private serverOut(Lorg/java_websocket/WebSocket;)V
    .locals 3

    .line 353
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverTaken:Ljava/util/concurrent/atomic/AtomicReference;

    const/4 v1, 0x0

    invoke-static {v0, p1, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticBackportWithForwarding0;->m(Ljava/util/concurrent/atomic/AtomicReference;Ljava/lang/Object;Ljava/lang/Object;)Z

    .line 354
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    if-eq v0, p1, :cond_0

    goto :goto_1

    .line 355
    :cond_0
    iput-object v1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    .line 356
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    if-eqz p1, :cond_1

    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    invoke-virtual {p1, v1}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->set(Lorg/json/JSONObject;)V

    .line 357
    :cond_1
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    invoke-interface {p1}, Ljava/util/Map;->values()Ljava/util/Collection;

    move-result-object p1

    invoke-interface {p1}, Ljava/util/Collection;->iterator()Ljava/util/Iterator;

    move-result-object p1

    :goto_0
    invoke-interface {p1}, Ljava/util/Iterator;->hasNext()Z

    move-result v0

    if-eqz v0, :cond_2

    invoke-interface {p1}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    move-result-object v0

    check-cast v0, Ltop/someless/beachbuggy/lan/LanHub$Player;

    iget-object v0, v0, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    const/16 v1, 0x3e9

    const-string v2, "host left"

    invoke-interface {v0, v1, v2}, Lorg/java_websocket/WebSocket;->close(ILjava/lang/String;)V

    goto :goto_0

    :cond_2
    :goto_1
    return-void
.end method

.method private takeServer(Lorg/java_websocket/WebSocket;)Z
    .locals 4

    .line 309
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverTaken:Ljava/util/concurrent/atomic/AtomicReference;

    invoke-virtual {v0}, Ljava/util/concurrent/atomic/AtomicReference;->get()Ljava/lang/Object;

    move-result-object v0

    check-cast v0, Lorg/java_websocket/WebSocket;

    const/4 v1, 0x0

    if-eqz v0, :cond_0

    .line 310
    invoke-interface {v0}, Lorg/java_websocket/WebSocket;->getReadyState()Lorg/java_websocket/enums/ReadyState;

    move-result-object v2

    sget-object v3, Lorg/java_websocket/enums/ReadyState;->CLOSED:Lorg/java_websocket/enums/ReadyState;

    if-ne v2, v3, :cond_0

    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverTaken:Ljava/util/concurrent/atomic/AtomicReference;

    invoke-static {v2, v0, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticBackportWithForwarding0;->m(Ljava/util/concurrent/atomic/AtomicReference;Ljava/lang/Object;Ljava/lang/Object;)Z

    .line 311
    :cond_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->serverTaken:Ljava/util/concurrent/atomic/AtomicReference;

    invoke-static {v0, v1, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticBackportWithForwarding0;->m(Ljava/util/concurrent/atomic/AtomicReference;Ljava/lang/Object;Ljava/lang/Object;)Z

    move-result p1

    return p1
.end method

.method private toPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;Ljava/lang/String;)V
    .locals 1

    if-eqz p1, :cond_1

    .line 420
    iget-object v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    invoke-interface {v0}, Lorg/java_websocket/WebSocket;->isOpen()Z

    move-result v0

    if-nez v0, :cond_0

    goto :goto_0

    .line 422
    :cond_0
    :try_start_0
    iget-object p1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    invoke-interface {p1, p2}, Lorg/java_websocket/WebSocket;->send(Ljava/lang/String;)V
    :try_end_0
    .catch Lorg/java_websocket/exceptions/WebsocketNotConnectedException; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    :cond_1
    :goto_0
    return-void
.end method

.method private toPlayer(Ltop/someless/beachbuggy/lan/LanHub$Player;[BII)V
    .locals 1

    if-eqz p1, :cond_1

    .line 429
    iget-object v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    invoke-interface {v0}, Lorg/java_websocket/WebSocket;->isOpen()Z

    move-result v0

    if-nez v0, :cond_0

    goto :goto_0

    .line 431
    :cond_0
    :try_start_0
    iget-object p1, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    invoke-static {p2, p3, p4}, Ljava/nio/ByteBuffer;->wrap([BII)Ljava/nio/ByteBuffer;

    move-result-object p2

    invoke-interface {p1, p2}, Lorg/java_websocket/WebSocket;->send(Ljava/nio/ByteBuffer;)V
    :try_end_0
    .catch Lorg/java_websocket/exceptions/WebsocketNotConnectedException; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    :cond_1
    :goto_0
    return-void
.end method

.method private toServer([B)V
    .locals 2

    .line 382
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    if-eqz v0, :cond_1

    .line 383
    invoke-interface {v0}, Lorg/java_websocket/WebSocket;->isOpen()Z

    move-result v1

    if-nez v1, :cond_0

    goto :goto_0

    .line 385
    :cond_0
    :try_start_0
    invoke-interface {v0, p1}, Lorg/java_websocket/WebSocket;->send([B)V
    :try_end_0
    .catch Lorg/java_websocket/exceptions/WebsocketNotConnectedException; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    :cond_1
    :goto_0
    return-void
.end method

.method private tokenMatches(Ljava/lang/String;)Z
    .locals 7

    .line 315
    const-string v0, "&"

    invoke-virtual {p1, v0}, Ljava/lang/String;->split(Ljava/lang/String;)[Ljava/lang/String;

    move-result-object p1

    array-length v0, p1

    const/4 v1, 0x0

    move v2, v1

    :goto_0
    if-ge v2, v0, :cond_3

    aget-object v3, p1, v2

    const/16 v4, 0x3d

    .line 316
    invoke-virtual {v3, v4}, Ljava/lang/String;->indexOf(I)I

    move-result v4

    if-gez v4, :cond_0

    move-object v5, v3

    goto :goto_1

    .line 317
    :cond_0
    invoke-virtual {v3, v1, v4}, Ljava/lang/String;->substring(II)Ljava/lang/String;

    move-result-object v5

    .line 318
    :goto_1
    const-string v6, "token"

    invoke-virtual {v5, v6}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result v5

    if-nez v5, :cond_1

    add-int/lit8 v2, v2, 0x1

    goto :goto_0

    :cond_1
    if-gez v4, :cond_2

    .line 321
    :try_start_0
    const-string p1, ""

    goto :goto_2

    :cond_2
    add-int/lit8 v4, v4, 0x1

    invoke-virtual {v3, v4}, Ljava/lang/String;->substring(I)Ljava/lang/String;

    move-result-object p1

    :goto_2
    const-string v0, "UTF-8"

    invoke-static {p1, v0}, Ljava/net/URLDecoder;->decode(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;

    move-result-object p1
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0
    .catch Ljava/lang/IllegalArgumentException; {:try_start_0 .. :try_end_0} :catch_0

    .line 325
    sget-object v0, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-virtual {p1, v0}, Ljava/lang/String;->getBytes(Ljava/nio/charset/Charset;)[B

    move-result-object p1

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->token:Ljava/lang/String;

    sget-object v1, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-virtual {v0, v1}, Ljava/lang/String;->getBytes(Ljava/nio/charset/Charset;)[B

    move-result-object v0

    invoke-static {p1, v0}, Ljava/security/MessageDigest;->isEqual([B[B)Z

    move-result p1

    return p1

    :catch_0
    :cond_3
    return v1
.end method


# virtual methods
.method begin()V
    .locals 8
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/io/IOException;
        }
    .end annotation

    .line 187
    invoke-virtual {p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->start()V

    .line 189
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->listening:Ljava/util/concurrent/CountDownLatch;

    sget-object v1, Ljava/util/concurrent/TimeUnit;->SECONDS:Ljava/util/concurrent/TimeUnit;

    const-wide/16 v2, 0xa

    invoke-virtual {v0, v2, v3, v1}, Ljava/util/concurrent/CountDownLatch;->await(JLjava/util/concurrent/TimeUnit;)Z

    move-result v0

    if-nez v0, :cond_0

    new-instance v0, Ljava/io/IOException;

    const-string v1, "the hub didn\'t start listening"

    invoke-direct {v0, v1}, Ljava/io/IOException;-><init>(Ljava/lang/String;)V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;
    :try_end_0
    .catch Ljava/lang/InterruptedException; {:try_start_0 .. :try_end_0} :catch_0

    goto :goto_0

    .line 191
    :catch_0
    invoke-static {}, Ljava/lang/Thread;->currentThread()Ljava/lang/Thread;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/Thread;->interrupt()V

    .line 192
    new-instance v0, Ljava/io/InterruptedIOException;

    const-string v1, "interrupted while starting the hub"

    invoke-direct {v0, v1}, Ljava/io/InterruptedIOException;-><init>(Ljava/lang/String;)V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;

    .line 194
    :cond_0
    :goto_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;

    if-nez v0, :cond_1

    .line 196
    :try_start_1
    invoke-virtual {p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->getPort()I

    move-result v0

    iput v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->port:I

    .line 197
    new-instance v0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    iget v1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->port:I

    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->this$0:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-static {v2}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$fgetbeaconPort(Ltop/someless/beachbuggy/lan/LanHub;)I

    move-result v2

    iget-object v3, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->this$0:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-static {v3}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$fgetlog(Ltop/someless/beachbuggy/lan/LanHub;)Ljava/util/function/Consumer;

    move-result-object v3

    invoke-direct {v0, v1, v2, v3}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;-><init>(IILjava/util/function/Consumer;)V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;
    :try_end_1
    .catch Ljava/io/IOException; {:try_start_1 .. :try_end_1} :catch_1

    goto :goto_1

    :catch_1
    move-exception v0

    .line 199
    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;

    .line 202
    :cond_1
    :goto_1
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;

    if-nez v0, :cond_2

    .line 206
    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->loop:Ljava/util/concurrent/ScheduledExecutorService;

    new-instance v2, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda8;

    invoke-direct {v2, p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda8;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;)V

    const-wide/16 v5, 0x1388

    sget-object v7, Ljava/util/concurrent/TimeUnit;->MILLISECONDS:Ljava/util/concurrent/TimeUnit;

    const-wide/16 v3, 0x1388

    invoke-interface/range {v1 .. v7}, Ljava/util/concurrent/ScheduledExecutorService;->scheduleAtFixedRate(Ljava/lang/Runnable;JJLjava/util/concurrent/TimeUnit;)Ljava/util/concurrent/ScheduledFuture;

    return-void

    .line 203
    :cond_2
    invoke-virtual {p0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->end()V

    .line 204
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;

    throw v0
.end method

.method end()V
    .locals 2

    .line 210
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    if-eqz v0, :cond_0

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->beacons:Ltop/someless/beachbuggy/lan/LanBeacons$Sender;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->close()V

    .line 212
    :cond_0
    :try_start_0
    const-string v0, "host left"

    const/16 v1, 0x3e8

    invoke-virtual {p0, v1, v0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->stop(ILjava/lang/String;)V
    :try_end_0
    .catch Ljava/lang/InterruptedException; {:try_start_0 .. :try_end_0} :catch_0

    goto :goto_0

    .line 214
    :catch_0
    invoke-static {}, Ljava/lang/Thread;->currentThread()Ljava/lang/Thread;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/Thread;->interrupt()V

    .line 216
    :goto_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->loop:Ljava/util/concurrent/ScheduledExecutorService;

    invoke-interface {v0}, Ljava/util/concurrent/ScheduledExecutorService;->shutdownNow()Ljava/util/List;

    return-void
.end method

.method public onClose(Lorg/java_websocket/WebSocket;ILjava/lang/String;Z)V
    .locals 0

    .line 302
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getAttachment()Ljava/lang/Object;

    move-result-object p2

    .line 303
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$sfgetROOM_SERVER()Ljava/lang/Object;

    move-result-object p3

    if-ne p2, p3, :cond_0

    new-instance p2, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;

    invoke-direct {p2, p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;)V

    invoke-direct {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    return-void

    .line 304
    :cond_0
    instance-of p1, p2, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz p1, :cond_1

    new-instance p1, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda1;

    invoke-direct {p1, p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda1;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ljava/lang/Object;)V

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    :cond_1
    return-void
.end method

.method public onError(Lorg/java_websocket/WebSocket;Ljava/lang/Exception;)V
    .locals 4

    if-nez p1, :cond_1

    .line 226
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->listening:Ljava/util/concurrent/CountDownLatch;

    invoke-virtual {v0}, Ljava/util/concurrent/CountDownLatch;->getCount()J

    move-result-wide v0

    const-wide/16 v2, 0x0

    cmp-long v0, v0, v2

    if-lez v0, :cond_1

    .line 227
    instance-of p1, p2, Ljava/io/IOException;

    if-eqz p1, :cond_0

    check-cast p2, Ljava/io/IOException;

    goto :goto_0

    :cond_0
    new-instance p1, Ljava/io/IOException;

    invoke-direct {p1, p2}, Ljava/io/IOException;-><init>(Ljava/lang/Throwable;)V

    move-object p2, p1

    :goto_0
    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->failure:Ljava/io/IOException;

    .line 228
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->listening:Ljava/util/concurrent/CountDownLatch;

    invoke-virtual {p1}, Ljava/util/concurrent/CountDownLatch;->countDown()V

    return-void

    :cond_1
    if-nez p1, :cond_2

    .line 230
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->this$0:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-static {p1}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$fgetlog(Ltop/someless/beachbuggy/lan/LanHub;)Ljava/util/function/Consumer;

    move-result-object p1

    new-instance v0, Ljava/lang/StringBuilder;

    const-string v1, "lan: hub: "

    invoke-direct {v0, v1}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {v0, p2}, Ljava/lang/StringBuilder;->append(Ljava/lang/Object;)Ljava/lang/StringBuilder;

    move-result-object p2

    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object p2

    invoke-interface {p1, p2}, Ljava/util/function/Consumer;->accept(Ljava/lang/Object;)V

    :cond_2
    return-void
.end method

.method public onMessage(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V
    .locals 3

    .line 269
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getAttachment()Ljava/lang/Object;

    move-result-object v0

    .line 270
    instance-of v1, v0, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz v1, :cond_0

    .line 271
    check-cast v0, Ltop/someless/beachbuggy/lan/LanHub$Player;

    .line 272
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide v1

    iput-wide v1, v0, Ltop/someless/beachbuggy/lan/LanHub$Player;->heardAt:J

    .line 273
    sget-object p1, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-virtual {p2, p1}, Ljava/lang/String;->getBytes(Ljava/nio/charset/Charset;)[B

    move-result-object p1

    .line 274
    new-instance p2, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda4;

    invoke-direct {p2, p0, v0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda4;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V

    invoke-direct {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    return-void

    .line 275
    :cond_0
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$sfgetROOM_SERVER()Ljava/lang/Object;

    move-result-object v1

    if-ne v0, v1, :cond_1

    .line 276
    new-instance v0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda5;

    invoke-direct {v0, p0, p1, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda5;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;Ljava/lang/String;)V

    invoke-direct {p0, v0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    :cond_1
    return-void
.end method

.method public onMessage(Lorg/java_websocket/WebSocket;Ljava/nio/ByteBuffer;)V
    .locals 2

    .line 282
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getAttachment()Ljava/lang/Object;

    move-result-object v0

    .line 283
    invoke-virtual {p2}, Ljava/nio/ByteBuffer;->remaining()I

    move-result v1

    new-array v1, v1, [B

    .line 284
    invoke-virtual {p2, v1}, Ljava/nio/ByteBuffer;->get([B)Ljava/nio/ByteBuffer;

    .line 285
    instance-of p2, v0, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz p2, :cond_0

    .line 286
    check-cast v0, Ltop/someless/beachbuggy/lan/LanHub$Player;

    .line 287
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide p1

    iput-wide p1, v0, Ltop/someless/beachbuggy/lan/LanHub$Player;->heardAt:J

    .line 288
    new-instance p1, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda10;

    invoke-direct {p1, p0, v0, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda10;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ltop/someless/beachbuggy/lan/LanHub$Player;[B)V

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    return-void

    .line 289
    :cond_0
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$sfgetROOM_SERVER()Ljava/lang/Object;

    move-result-object p2

    if-ne v0, p2, :cond_1

    .line 290
    new-instance p2, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;

    invoke-direct {p2, p0, p1, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;[B)V

    invoke-direct {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    :cond_1
    return-void
.end method

.method public onOpen(Lorg/java_websocket/WebSocket;Lorg/java_websocket/handshake/ClientHandshake;)V
    .locals 1

    .line 262
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getAttachment()Ljava/lang/Object;

    move-result-object p2

    .line 263
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$sfgetROOM_SERVER()Ljava/lang/Object;

    move-result-object v0

    if-ne p2, v0, :cond_0

    new-instance p2, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda6;

    invoke-direct {p2, p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda6;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;)V

    invoke-direct {p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    return-void

    .line 264
    :cond_0
    instance-of p1, p2, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz p1, :cond_1

    new-instance p1, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda7;

    invoke-direct {p1, p0, p2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda7;-><init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Ljava/lang/Object;)V

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->post(Ljava/lang/Runnable;)V

    :cond_1
    return-void
.end method

.method public onStart()V
    .locals 1

    .line 221
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->listening:Ljava/util/concurrent/CountDownLatch;

    invoke-virtual {v0}, Ljava/util/concurrent/CountDownLatch;->countDown()V

    return-void
.end method

.method public onWebsocketHandshakeReceivedAsServer(Lorg/java_websocket/WebSocket;Lorg/java_websocket/drafts/Draft;Lorg/java_websocket/handshake/ClientHandshake;)Lorg/java_websocket/handshake/ServerHandshakeBuilder;
    .locals 4
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Lorg/java_websocket/exceptions/InvalidDataException;
        }
    .end annotation

    .line 239
    invoke-super {p0, p1, p2, p3}, Lorg/java_websocket/server/WebSocketServer;->onWebsocketHandshakeReceivedAsServer(Lorg/java_websocket/WebSocket;Lorg/java_websocket/drafts/Draft;Lorg/java_websocket/handshake/ClientHandshake;)Lorg/java_websocket/handshake/ServerHandshakeBuilder;

    move-result-object p2

    .line 240
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getResourceDescriptor()Ljava/lang/String;

    move-result-object v0

    if-eqz v0, :cond_0

    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getResourceDescriptor()Ljava/lang/String;

    move-result-object p3

    goto :goto_0

    :cond_0
    invoke-interface {p3}, Lorg/java_websocket/handshake/ClientHandshake;->getResourceDescriptor()Ljava/lang/String;

    move-result-object p3

    :goto_0
    const/16 v0, 0x3f

    .line 241
    invoke-virtual {p3, v0}, Ljava/lang/String;->indexOf(I)I

    move-result v0

    if-gez v0, :cond_1

    move-object v1, p3

    goto :goto_1

    :cond_1
    const/4 v1, 0x0

    .line 242
    invoke-virtual {p3, v1, v0}, Ljava/lang/String;->substring(II)Ljava/lang/String;

    move-result-object v1

    .line 243
    :goto_1
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getRemoteSocketAddress()Ljava/net/InetSocketAddress;

    move-result-object v2

    if-eqz v2, :cond_2

    .line 244
    invoke-virtual {v2}, Ljava/net/InetSocketAddress;->getAddress()Ljava/net/InetAddress;

    move-result-object v2

    goto :goto_2

    :cond_2
    const/4 v2, 0x0

    :goto_2
    if-eqz v2, :cond_9

    .line 246
    const-string v3, "/hub"

    invoke-virtual {v1, v3}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result v3

    if-eqz v3, :cond_6

    .line 247
    invoke-virtual {v2}, Ljava/net/InetAddress;->isLoopbackAddress()Z

    move-result v1

    if-eqz v1, :cond_5

    if-gez v0, :cond_3

    const-string p3, ""

    goto :goto_3

    :cond_3
    add-int/lit8 v0, v0, 0x1

    invoke-virtual {p3, v0}, Ljava/lang/String;->substring(I)Ljava/lang/String;

    move-result-object p3

    :goto_3
    invoke-direct {p0, p3}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->tokenMatches(Ljava/lang/String;)Z

    move-result p3

    if-eqz p3, :cond_5

    .line 248
    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->takeServer(Lorg/java_websocket/WebSocket;)Z

    move-result p3

    if-eqz p3, :cond_4

    .line 249
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$sfgetROOM_SERVER()Ljava/lang/Object;

    move-result-object p3

    invoke-interface {p1, p3}, Lorg/java_websocket/WebSocket;->setAttachment(Ljava/lang/Object;)V

    return-object p2

    .line 248
    :cond_4
    const-string p1, "a room server is connected"

    invoke-static {p1}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smrefuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;

    move-result-object p1

    throw p1

    .line 247
    :cond_5
    const-string p1, "forbidden"

    invoke-static {p1}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smrefuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;

    move-result-object p1

    throw p1

    .line 252
    :cond_6
    const-string p3, "/net"

    invoke-virtual {v1, p3}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result p3

    if-eqz p3, :cond_8

    .line 253
    iget-object p3, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->server:Lorg/java_websocket/WebSocket;

    if-eqz p3, :cond_7

    iget-object p3, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->players:Ljava/util/Map;

    invoke-interface {p3}, Ljava/util/Map;->size()I

    move-result p3

    const/16 v0, 0x10

    if-ge p3, v0, :cond_7

    .line 254
    new-instance p3, Ltop/someless/beachbuggy/lan/LanHub$Player;

    invoke-virtual {v2}, Ljava/net/InetAddress;->getHostAddress()Ljava/lang/String;

    move-result-object v0

    invoke-static {v0}, Ltop/someless/beachbuggy/lan/LanBeacons;->plain(Ljava/lang/String;)Ljava/lang/String;

    move-result-object v0

    invoke-direct {p3, p1, v0}, Ltop/someless/beachbuggy/lan/LanHub$Player;-><init>(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V

    invoke-interface {p1, p3}, Lorg/java_websocket/WebSocket;->setAttachment(Ljava/lang/Object;)V

    return-object p2

    .line 253
    :cond_7
    const-string p1, "no room server, or no room"

    invoke-static {p1}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smrefuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;

    move-result-object p1

    throw p1

    .line 257
    :cond_8
    const-string p1, "not found"

    invoke-static {p1}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smrefuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;

    move-result-object p1

    throw p1

    .line 245
    :cond_9
    const-string p1, "gone"

    invoke-static {p1}, Ltop/someless/beachbuggy/lan/LanHub;->-$$Nest$smrefuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;

    move-result-object p1

    throw p1
.end method

.method public onWebsocketPong(Lorg/java_websocket/WebSocket;Lorg/java_websocket/framing/Framedata;)V
    .locals 2

    .line 296
    invoke-interface {p1}, Lorg/java_websocket/WebSocket;->getAttachment()Ljava/lang/Object;

    move-result-object p1

    .line 297
    instance-of p2, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;

    if-eqz p2, :cond_0

    check-cast p1, Ltop/someless/beachbuggy/lan/LanHub$Player;

    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide v0

    iput-wide v0, p1, Ltop/someless/beachbuggy/lan/LanHub$Player;->heardAt:J

    :cond_0
    return-void
.end method
