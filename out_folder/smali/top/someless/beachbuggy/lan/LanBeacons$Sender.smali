.class public final Ltop/someless/beachbuggy/lan/LanBeacons$Sender;
.super Ljava/lang/Object;
.source "LanBeacons.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Ltop/someless/beachbuggy/lan/LanBeacons;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x19
    name = "Sender"
.end annotation


# instance fields
.field private final beaconPort:I

.field private volatile datagram:[B

.field private final hubPort:I

.field private final log:Ljava/util/function/Consumer;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;"
        }
    .end annotation
.end field

.field private final socket:Ljava/nio/channels/DatagramChannel;

.field private final timer:Ljava/util/concurrent/ScheduledExecutorService;


# direct methods
.method public static synthetic $r8$lambda$NRpYghxO6B7D42RF9hTo5fYg2z0(Ltop/someless/beachbuggy/lan/LanBeacons$Sender;)V
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->sendSafely()V

    return-void
.end method

.method public constructor <init>(IILjava/util/function/Consumer;)V
    .locals 7
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(II",
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;)V"
        }
    .end annotation

    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/io/IOException;
        }
    .end annotation

    .line 62
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 63
    iput p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->hubPort:I

    .line 64
    iput p2, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->beaconPort:I

    .line 65
    iput-object p3, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->log:Ljava/util/function/Consumer;

    .line 66
    sget-object p1, Ljava/net/StandardProtocolFamily;->INET:Ljava/net/StandardProtocolFamily;

    invoke-static {p1}, Ljava/nio/channels/DatagramChannel;->open(Ljava/net/ProtocolFamily;)Ljava/nio/channels/DatagramChannel;

    move-result-object p1

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->socket:Ljava/nio/channels/DatagramChannel;

    .line 68
    :try_start_0
    sget-object p2, Ljava/net/StandardSocketOptions;->SO_BROADCAST:Ljava/net/SocketOption;

    const/4 p3, 0x1

    invoke-static {p3}, Ljava/lang/Boolean;->valueOf(Z)Ljava/lang/Boolean;

    move-result-object p3

    invoke-virtual {p1, p2, p3}, Ljava/nio/channels/DatagramChannel;->setOption(Ljava/net/SocketOption;Ljava/lang/Object;)Ljava/nio/channels/DatagramChannel;

    .line 69
    new-instance p2, Ljava/net/InetSocketAddress;

    invoke-static {}, Ltop/someless/beachbuggy/lan/LanBeacons;->-$$Nest$smanyIpv4()Ljava/net/InetAddress;

    move-result-object p3

    const/4 v0, 0x0

    invoke-direct {p2, p3, v0}, Ljava/net/InetSocketAddress;-><init>(Ljava/net/InetAddress;I)V

    invoke-virtual {p1, p2}, Ljava/nio/channels/DatagramChannel;->bind(Ljava/net/SocketAddress;)Ljava/nio/channels/DatagramChannel;
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0

    .line 74
    new-instance p1, Ltop/someless/beachbuggy/lan/LanBeacons$Sender$$ExternalSyntheticLambda1;

    invoke-direct {p1}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender$$ExternalSyntheticLambda1;-><init>()V

    invoke-static {p1}, Ljava/util/concurrent/Executors;->newSingleThreadScheduledExecutor(Ljava/util/concurrent/ThreadFactory;)Ljava/util/concurrent/ScheduledExecutorService;

    move-result-object v0

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->timer:Ljava/util/concurrent/ScheduledExecutorService;

    .line 79
    new-instance v1, Ltop/someless/beachbuggy/lan/LanBeacons$Sender$$ExternalSyntheticLambda0;

    invoke-direct {v1, p0}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender$$ExternalSyntheticLambda0;-><init>(Ltop/someless/beachbuggy/lan/LanBeacons$Sender;)V

    const-wide/16 v4, 0x3e8

    sget-object v6, Ljava/util/concurrent/TimeUnit;->MILLISECONDS:Ljava/util/concurrent/TimeUnit;

    const-wide/16 v2, 0x3e8

    invoke-interface/range {v0 .. v6}, Ljava/util/concurrent/ScheduledExecutorService;->scheduleAtFixedRate(Ljava/lang/Runnable;JJLjava/util/concurrent/TimeUnit;)Ljava/util/concurrent/ScheduledFuture;

    return-void

    :catch_0
    move-exception v0

    move-object p1, v0

    .line 71
    iget-object p2, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->socket:Ljava/nio/channels/DatagramChannel;

    invoke-virtual {p2}, Ljava/nio/channels/DatagramChannel;->close()V

    .line 72
    throw p1
.end method

.method private datagram(Lorg/json/JSONObject;)[B
    .locals 2

    .line 108
    :try_start_0
    new-instance v0, Lorg/json/JSONObject;

    invoke-virtual {p1}, Lorg/json/JSONObject;->toString()Ljava/lang/String;

    move-result-object p1

    invoke-direct {v0, p1}, Lorg/json/JSONObject;-><init>(Ljava/lang/String;)V

    .line 109
    const-string p1, "bbr"

    const-string v1, "lan"

    invoke-virtual {v0, p1, v1}, Lorg/json/JSONObject;->put(Ljava/lang/String;Ljava/lang/Object;)Lorg/json/JSONObject;

    .line 110
    const-string p1, "v"

    const/4 v1, 0x1

    invoke-virtual {v0, p1, v1}, Lorg/json/JSONObject;->put(Ljava/lang/String;I)Lorg/json/JSONObject;

    .line 111
    const-string p1, "port"

    iget v1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->hubPort:I

    invoke-virtual {v0, p1, v1}, Lorg/json/JSONObject;->put(Ljava/lang/String;I)Lorg/json/JSONObject;

    .line 112
    invoke-virtual {v0}, Lorg/json/JSONObject;->toString()Ljava/lang/String;

    move-result-object p1

    sget-object v0, Ljava/nio/charset/StandardCharsets;->UTF_8:Ljava/nio/charset/Charset;

    invoke-virtual {p1, v0}, Ljava/lang/String;->getBytes(Ljava/nio/charset/Charset;)[B

    move-result-object p1
    :try_end_0
    .catch Lorg/json/JSONException; {:try_start_0 .. :try_end_0} :catch_0

    return-object p1

    :catch_0
    const/4 p1, 0x0

    return-object p1
.end method

.method static synthetic lambda$new$0(Ljava/lang/Runnable;)Ljava/lang/Thread;
    .locals 2

    .line 75
    new-instance v0, Ljava/lang/Thread;

    const-string v1, "lan-beacons"

    invoke-direct {v0, p0, v1}, Ljava/lang/Thread;-><init>(Ljava/lang/Runnable;Ljava/lang/String;)V

    const/4 p0, 0x1

    .line 76
    invoke-virtual {v0, p0}, Ljava/lang/Thread;->setDaemon(Z)V

    return-object v0
.end method

.method private send()V
    .locals 7

    .line 127
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->datagram:[B

    if-eqz v0, :cond_1

    .line 128
    array-length v1, v0

    const/16 v2, 0x4b0

    if-le v1, v2, :cond_0

    goto :goto_1

    .line 129
    :cond_0
    new-instance v1, Ljava/util/LinkedHashSet;

    invoke-direct {v1}, Ljava/util/LinkedHashSet;-><init>()V

    const/4 v2, 0x4

    .line 131
    :try_start_0
    new-array v2, v2, [B

    fill-array-data v2, :array_0

    invoke-static {v2}, Ljava/net/InetAddress;->getByAddress([B)Ljava/net/InetAddress;

    move-result-object v2

    invoke-interface {v1, v2}, Ljava/util/Set;->add(Ljava/lang/Object;)Z
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0

    .line 135
    :catch_0
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanBeacons;->broadcastAddresses()Ljava/util/List;

    move-result-object v2

    invoke-interface {v1, v2}, Ljava/util/Set;->addAll(Ljava/util/Collection;)Z

    .line 136
    invoke-interface {v1}, Ljava/util/Set;->iterator()Ljava/util/Iterator;

    move-result-object v1

    :catch_1
    :goto_0
    invoke-interface {v1}, Ljava/util/Iterator;->hasNext()Z

    move-result v2

    if-eqz v2, :cond_1

    invoke-interface {v1}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    move-result-object v2

    check-cast v2, Ljava/net/InetAddress;

    .line 138
    :try_start_1
    iget-object v3, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->socket:Ljava/nio/channels/DatagramChannel;

    invoke-static {v0}, Ljava/nio/ByteBuffer;->wrap([B)Ljava/nio/ByteBuffer;

    move-result-object v4

    new-instance v5, Ljava/net/InetSocketAddress;

    iget v6, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->beaconPort:I

    invoke-direct {v5, v2, v6}, Ljava/net/InetSocketAddress;-><init>(Ljava/net/InetAddress;I)V

    invoke-virtual {v3, v4, v5}, Ljava/nio/channels/DatagramChannel;->send(Ljava/nio/ByteBuffer;Ljava/net/SocketAddress;)I
    :try_end_1
    .catch Ljava/io/IOException; {:try_start_1 .. :try_end_1} :catch_1

    goto :goto_0

    :cond_1
    :goto_1
    return-void

    nop

    :array_0
    .array-data 1
        -0x1t
        -0x1t
        -0x1t
        -0x1t
    .end array-data
.end method

.method private sendSafely()V
    .locals 4

    .line 120
    :try_start_0
    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->send()V
    :try_end_0
    .catch Ljava/lang/RuntimeException; {:try_start_0 .. :try_end_0} :catch_0

    return-void

    :catch_0
    move-exception v0

    .line 122
    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->log:Ljava/util/function/Consumer;

    new-instance v2, Ljava/lang/StringBuilder;

    const-string v3, "lan: beacons: "

    invoke-direct {v2, v3}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {v2, v0}, Ljava/lang/StringBuilder;->append(Ljava/lang/Object;)Ljava/lang/StringBuilder;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v0

    invoke-interface {v1, v0}, Ljava/util/function/Consumer;->accept(Ljava/lang/Object;)V

    return-void
.end method


# virtual methods
.method public close()V
    .locals 1

    const/4 v0, 0x0

    .line 96
    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->datagram:[B

    .line 97
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->timer:Ljava/util/concurrent/ScheduledExecutorService;

    invoke-interface {v0}, Ljava/util/concurrent/ScheduledExecutorService;->shutdownNow()Ljava/util/List;

    .line 99
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->socket:Ljava/nio/channels/DatagramChannel;

    invoke-virtual {v0}, Ljava/nio/channels/DatagramChannel;->close()V
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    return-void
.end method

.method public declared-synchronized set(Lorg/json/JSONObject;)V
    .locals 1

    monitor-enter p0

    .line 84
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->datagram:[B

    if-nez v0, :cond_0

    const/4 v0, 0x1

    goto :goto_0

    :cond_0
    const/4 v0, 0x0

    :goto_0
    if-nez p1, :cond_1

    const/4 p1, 0x0

    goto :goto_1

    .line 85
    :cond_1
    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->datagram(Lorg/json/JSONObject;)[B

    move-result-object p1

    :goto_1
    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->datagram:[B

    if-eqz v0, :cond_2

    .line 86
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->datagram:[B
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    if-eqz p1, :cond_2

    .line 88
    :try_start_1
    iget-object p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender;->timer:Ljava/util/concurrent/ScheduledExecutorService;

    new-instance v0, Ltop/someless/beachbuggy/lan/LanBeacons$Sender$$ExternalSyntheticLambda0;

    invoke-direct {v0, p0}, Ltop/someless/beachbuggy/lan/LanBeacons$Sender$$ExternalSyntheticLambda0;-><init>(Ltop/someless/beachbuggy/lan/LanBeacons$Sender;)V

    invoke-interface {p1, v0}, Ljava/util/concurrent/ScheduledExecutorService;->execute(Ljava/lang/Runnable;)V
    :try_end_1
    .catch Ljava/util/concurrent/RejectedExecutionException; {:try_start_1 .. :try_end_1} :catch_0
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    .line 93
    :catch_0
    :cond_2
    monitor-exit p0

    return-void

    :catchall_0
    move-exception p1

    :try_start_2
    monitor-exit p0
    :try_end_2
    .catchall {:try_start_2 .. :try_end_2} :catchall_0

    throw p1
.end method
