.class public final Ltop/someless/beachbuggy/lan/LanHub;
.super Ljava/lang/Object;
.source "LanHub.java"


# annotations
.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Ltop/someless/beachbuggy/lan/LanHub$Hosting;,
        Ltop/someless/beachbuggy/lan/LanHub$Started;,
        Ltop/someless/beachbuggy/lan/LanHub$Player;
    }
.end annotation


# static fields
.field public static final BEACON_PORT:I = 0xa2f8

.field private static final BINARY:B = 0x3t

.field private static final CLOSE:B = 0x4t

.field public static final HUB_PORT:I = 0xa302

.field private static final MAX_MESSAGE:I = 0x10000

.field private static final MAX_PLAYERS:I = 0x10

.field private static final MULTI:B = 0x5t

.field private static final OPEN:B = 0x1t

.field private static final PING_EVERY:J = 0x1388L

.field private static final PORTS:I = 0xa

.field private static final ROOM_SERVER:Ljava/lang/Object;

.field private static final SILENT_FOR:J = 0x3a98L

.field private static final TEXT:B = 0x2t


# instance fields
.field private final beaconPort:I

.field private hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

.field private final log:Ljava/util/function/Consumer;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;"
        }
    .end annotation
.end field

.field private final nextId:Ljava/util/concurrent/atomic/AtomicLong;

.field private final portFrom:I


# direct methods
.method static bridge synthetic -$$Nest$fgetbeaconPort(Ltop/someless/beachbuggy/lan/LanHub;)I
    .locals 0

    iget p0, p0, Ltop/someless/beachbuggy/lan/LanHub;->beaconPort:I

    return p0
.end method

.method static bridge synthetic -$$Nest$fgetlog(Ltop/someless/beachbuggy/lan/LanHub;)Ljava/util/function/Consumer;
    .locals 0

    iget-object p0, p0, Ltop/someless/beachbuggy/lan/LanHub;->log:Ljava/util/function/Consumer;

    return-object p0
.end method

.method static bridge synthetic -$$Nest$fgetnextId(Ltop/someless/beachbuggy/lan/LanHub;)Ljava/util/concurrent/atomic/AtomicLong;
    .locals 0

    iget-object p0, p0, Ltop/someless/beachbuggy/lan/LanHub;->nextId:Ljava/util/concurrent/atomic/AtomicLong;

    return-object p0
.end method

.method static bridge synthetic -$$Nest$sfgetROOM_SERVER()Ljava/lang/Object;
    .locals 1

    sget-object v0, Ltop/someless/beachbuggy/lan/LanHub;->ROOM_SERVER:Ljava/lang/Object;

    return-object v0
.end method

.method static bridge synthetic -$$Nest$smanyIpv4()Ljava/net/InetAddress;
    .locals 1

    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->anyIpv4()Ljava/net/InetAddress;

    move-result-object v0

    return-object v0
.end method

.method static bridge synthetic -$$Nest$smframe(BJ[BII)[B
    .locals 0

    invoke-static/range {p0 .. p5}, Ltop/someless/beachbuggy/lan/LanHub;->frame(BJ[BII)[B

    move-result-object p0

    return-object p0
.end method

.method static bridge synthetic -$$Nest$smrefuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;
    .locals 0

    invoke-static {p0}, Ltop/someless/beachbuggy/lan/LanHub;->refuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;

    move-result-object p0

    return-object p0
.end method

.method static bridge synthetic -$$Nest$smu32([BI)J
    .locals 0

    invoke-static {p0, p1}, Ltop/someless/beachbuggy/lan/LanHub;->u32([BI)J

    move-result-wide p0

    return-wide p0
.end method

.method static constructor <clinit>()V
    .locals 1

    .line 154
    new-instance v0, Ljava/lang/Object;

    invoke-direct {v0}, Ljava/lang/Object;-><init>()V

    sput-object v0, Ltop/someless/beachbuggy/lan/LanHub;->ROOM_SERVER:Ljava/lang/Object;

    return-void
.end method

.method public constructor <init>(IILjava/util/function/Consumer;)V
    .locals 3
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(II",
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;)V"
        }
    .end annotation

    .line 102
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 93
    new-instance v0, Ljava/util/concurrent/atomic/AtomicLong;

    const-wide/16 v1, 0x1

    invoke-direct {v0, v1, v2}, Ljava/util/concurrent/atomic/AtomicLong;-><init>(J)V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->nextId:Ljava/util/concurrent/atomic/AtomicLong;

    .line 103
    iput p1, p0, Ltop/someless/beachbuggy/lan/LanHub;->portFrom:I

    .line 104
    iput p2, p0, Ltop/someless/beachbuggy/lan/LanHub;->beaconPort:I

    .line 105
    iput-object p3, p0, Ltop/someless/beachbuggy/lan/LanHub;->log:Ljava/util/function/Consumer;

    return-void
.end method

.method public constructor <init>(Ljava/util/function/Consumer;)V
    .locals 2
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/util/function/Consumer<",
            "Ljava/lang/String;",
            ">;)V"
        }
    .end annotation

    const v0, 0xa302

    const v1, 0xa2f8

    .line 98
    invoke-direct {p0, v0, v1, p1}, Ltop/someless/beachbuggy/lan/LanHub;-><init>(IILjava/util/function/Consumer;)V

    return-void
.end method

.method private static anyIpv4()Ljava/net/InetAddress;
    .locals 2

    const/4 v0, 0x4

    .line 499
    :try_start_0
    new-array v0, v0, [B

    fill-array-data v0, :array_0

    invoke-static {v0}, Ljava/net/InetAddress;->getByAddress([B)Ljava/net/InetAddress;

    move-result-object v0
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0

    return-object v0

    :catch_0
    move-exception v0

    .line 501
    new-instance v1, Ljava/lang/IllegalStateException;

    invoke-direct {v1, v0}, Ljava/lang/IllegalStateException;-><init>(Ljava/lang/Throwable;)V

    throw v1

    :array_0
    .array-data 1
        0x0t
        0x0t
        0x0t
        0x0t
    .end array-data
.end method

.method private static frame(BJ[BII)[B
    .locals 1

    add-int/lit8 v0, p5, 0x5

    .line 480
    invoke-static {v0}, Ljava/nio/ByteBuffer;->allocate(I)Ljava/nio/ByteBuffer;

    move-result-object v0

    .line 481
    invoke-virtual {v0, p0}, Ljava/nio/ByteBuffer;->put(B)Ljava/nio/ByteBuffer;

    move-result-object p0

    long-to-int p1, p1

    invoke-virtual {p0, p1}, Ljava/nio/ByteBuffer;->putInt(I)Ljava/nio/ByteBuffer;

    move-result-object p0

    invoke-virtual {p0, p3, p4, p5}, Ljava/nio/ByteBuffer;->put([BII)Ljava/nio/ByteBuffer;

    .line 482
    invoke-virtual {v0}, Ljava/nio/ByteBuffer;->array()[B

    move-result-object p0

    return-object p0
.end method

.method private static refuse(Ljava/lang/String;)Lorg/java_websocket/exceptions/InvalidDataException;
    .locals 2

    .line 476
    new-instance v0, Lorg/java_websocket/exceptions/InvalidDataException;

    const/16 v1, 0x3f0

    invoke-direct {v0, v1, p0}, Lorg/java_websocket/exceptions/InvalidDataException;-><init>(ILjava/lang/String;)V

    return-object v0
.end method

.method private static token()Ljava/lang/String;
    .locals 6

    const/16 v0, 0x10

    .line 490
    new-array v1, v0, [B

    .line 491
    new-instance v2, Ljava/security/SecureRandom;

    invoke-direct {v2}, Ljava/security/SecureRandom;-><init>()V

    invoke-virtual {v2, v1}, Ljava/security/SecureRandom;->nextBytes([B)V

    .line 492
    new-instance v2, Ljava/lang/StringBuilder;

    const/16 v3, 0x20

    invoke-direct {v2, v3}, Ljava/lang/StringBuilder;-><init>(I)V

    const/4 v3, 0x0

    :goto_0
    if-ge v3, v0, :cond_0

    .line 493
    aget-byte v4, v1, v3

    and-int/lit16 v4, v4, 0xff

    invoke-static {v4}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;

    move-result-object v4

    filled-new-array {v4}, [Ljava/lang/Object;

    move-result-object v4

    const-string v5, "%02x"

    invoke-static {v5, v4}, Ljava/lang/String;->format(Ljava/lang/String;[Ljava/lang/Object;)Ljava/lang/String;

    move-result-object v4

    invoke-virtual {v2, v4}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    add-int/lit8 v3, v3, 0x1

    goto :goto_0

    .line 494
    :cond_0
    invoke-virtual {v2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v0

    return-object v0
.end method

.method private static u32([BI)J
    .locals 2

    const/4 v0, 0x4

    .line 486
    invoke-static {p0, p1, v0}, Ljava/nio/ByteBuffer;->wrap([BII)Ljava/nio/ByteBuffer;

    move-result-object p0

    invoke-virtual {p0}, Ljava/nio/ByteBuffer;->getInt()I

    move-result p0

    int-to-long p0, p0

    const-wide v0, 0xffffffffL

    and-long/2addr p0, v0

    return-wide p0
.end method


# virtual methods
.method public declared-synchronized running()Z
    .locals 1

    monitor-enter p0

    .line 138
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;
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

.method public declared-synchronized start()Ltop/someless/beachbuggy/lan/LanHub$Started;
    .locals 7
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/io/IOException;
        }
    .end annotation

    monitor-enter p0

    .line 110
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    if-nez v0, :cond_5

    .line 111
    invoke-static {}, Ltop/someless/beachbuggy/lan/LanHub;->token()Ljava/lang/String;

    move-result-object v0

    .line 113
    iget v1, p0, Ltop/someless/beachbuggy/lan/LanHub;->portFrom:I

    if-nez v1, :cond_0

    const/4 v1, 0x1

    goto :goto_0

    :cond_0
    const/high16 v2, 0x10000

    sub-int/2addr v2, v1

    const/16 v1, 0xa

    invoke-static {v1, v2}, Ljava/lang/Math;->min(II)I

    move-result v1

    :goto_0
    const/4 v2, 0x0

    const/4 v3, 0x0

    move v4, v2

    :goto_1
    if-ge v4, v1, :cond_2

    .line 114
    iget-object v5, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    if-nez v5, :cond_2

    .line 115
    new-instance v5, Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iget v6, p0, Ltop/someless/beachbuggy/lan/LanHub;->portFrom:I

    if-nez v6, :cond_1

    move v6, v2

    goto :goto_2

    :cond_1
    add-int/2addr v6, v4

    :goto_2
    invoke-direct {v5, p0, v6, v0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;-><init>(Ltop/someless/beachbuggy/lan/LanHub;ILjava/lang/String;)V
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    .line 117
    :try_start_1
    invoke-virtual {v5}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->begin()V

    .line 118
    iput-object v5, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;
    :try_end_1
    .catch Ljava/net/BindException; {:try_start_1 .. :try_end_1} :catch_0
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    goto :goto_3

    :catch_0
    move-exception v3

    :goto_3
    add-int/lit8 v4, v4, 0x1

    goto :goto_1

    .line 123
    :cond_2
    :try_start_2
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    if-nez v0, :cond_4

    if-eqz v3, :cond_3

    goto :goto_4

    :cond_3
    new-instance v3, Ljava/net/BindException;

    const-string v0, "no port to listen on"

    invoke-direct {v3, v0}, Ljava/net/BindException;-><init>(Ljava/lang/String;)V

    :goto_4
    throw v3

    .line 124
    :cond_4
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->log:Ljava/util/function/Consumer;

    new-instance v1, Ljava/lang/StringBuilder;

    invoke-direct {v1}, Ljava/lang/StringBuilder;-><init>()V

    const-string v2, "lan: hosting on port "

    invoke-virtual {v1, v2}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v1

    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iget v2, v2, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->port:I

    invoke-virtual {v1, v2}, Ljava/lang/StringBuilder;->append(I)Ljava/lang/StringBuilder;

    move-result-object v1

    invoke-virtual {v1}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v1

    invoke-interface {v0, v1}, Ljava/util/function/Consumer;->accept(Ljava/lang/Object;)V

    .line 126
    :cond_5
    new-instance v0, Ltop/someless/beachbuggy/lan/LanHub$Started;

    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iget v1, v1, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->port:I

    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iget-object v2, v2, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->token:Ljava/lang/String;

    invoke-direct {v0, v1, v2}, Ltop/someless/beachbuggy/lan/LanHub$Started;-><init>(ILjava/lang/String;)V
    :try_end_2
    .catchall {:try_start_2 .. :try_end_2} :catchall_0

    monitor-exit p0

    return-object v0

    :catchall_0
    move-exception v0

    :try_start_3
    monitor-exit p0
    :try_end_3
    .catchall {:try_start_3 .. :try_end_3} :catchall_0

    throw v0
.end method

.method public declared-synchronized stop()V
    .locals 2

    monitor-enter p0

    .line 131
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;
    :try_end_0
    .catchall {:try_start_0 .. :try_end_0} :catchall_0

    if-nez v0, :cond_0

    monitor-exit p0

    return-void

    .line 132
    :cond_0
    :try_start_1
    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->end()V

    const/4 v0, 0x0

    .line 133
    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->hosting:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    .line 134
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub;->log:Ljava/util/function/Consumer;

    const-string v1, "lan: stopped hosting"

    invoke-interface {v0, v1}, Ljava/util/function/Consumer;->accept(Ljava/lang/Object;)V
    :try_end_1
    .catchall {:try_start_1 .. :try_end_1} :catchall_0

    .line 135
    monitor-exit p0

    return-void

    :catchall_0
    move-exception v0

    :try_start_2
    monitor-exit p0
    :try_end_2
    .catchall {:try_start_2 .. :try_end_2} :catchall_0

    throw v0
.end method
