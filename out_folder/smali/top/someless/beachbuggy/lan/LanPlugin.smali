.class public Ltop/someless/beachbuggy/lan/LanPlugin;
.super Lcom/getcapacitor/Plugin;
.source "LanPlugin.java"


# annotations
.annotation runtime Lcom/getcapacitor/annotation/CapacitorPlugin;
    name = "Lan"
.end annotation

.annotation system Ldalvik/annotation/MemberClasses;
    value = {
        Ltop/someless/beachbuggy/lan/LanPlugin$Job;
    }
.end annotation


# static fields
.field private static final TAG:Ljava/lang/String; = "Lan"


# instance fields
.field private final finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

.field private final hub:Ltop/someless/beachbuggy/lan/LanHub;

.field private multicast:Landroid/net/wifi/WifiManager$MulticastLock;

.field private final work:Ljava/util/concurrent/ExecutorService;


# direct methods
.method public static synthetic $r8$lambda$41Dz79t9R7HPgfuQaiVOhUoFHPo(Ljava/lang/String;)V
    .locals 0

    invoke-static {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->log(Ljava/lang/String;)V

    return-void
.end method

.method public static synthetic $r8$lambda$CfnJLQ1nQ3HeYCQqCcCzaZZ4B-I(Ltop/someless/beachbuggy/lan/LanPlugin;)V
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->lambda$handleOnDestroy$6()V

    return-void
.end method

.method public static synthetic $r8$lambda$RQxskbQrUtnF30foPIZstCeJC7U(Ltop/someless/beachbuggy/lan/LanPlugin;)Lcom/getcapacitor/JSObject;
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->lambda$hostStart$1()Lcom/getcapacitor/JSObject;

    move-result-object p0

    return-object p0
.end method

.method public static synthetic $r8$lambda$ZaTkl2GZwGKzLvfNYeA40HhZJ5Y(Ltop/someless/beachbuggy/lan/LanPlugin;)Lcom/getcapacitor/JSObject;
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->lambda$hostStop$2()Lcom/getcapacitor/JSObject;

    move-result-object p0

    return-object p0
.end method

.method public static synthetic $r8$lambda$c1EQK-GTrQ-b_ACpT6I5GcJKMMk(Ltop/someless/beachbuggy/lan/LanPlugin;)Lcom/getcapacitor/JSObject;
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->lambda$games$3()Lcom/getcapacitor/JSObject;

    move-result-object p0

    return-object p0
.end method

.method public static synthetic $r8$lambda$iJ29ha9mKjwPwFqnUHK7_nfXDsk(Ltop/someless/beachbuggy/lan/LanPlugin;)Lcom/getcapacitor/JSObject;
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->lambda$stopLooking$4()Lcom/getcapacitor/JSObject;

    move-result-object p0

    return-object p0
.end method

.method public constructor <init>()V
    .locals 5

    .line 31
    invoke-direct {p0}, Lcom/getcapacitor/Plugin;-><init>()V

    .line 35
    new-instance v0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda4;

    invoke-direct {v0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda4;-><init>()V

    invoke-static {v0}, Ljava/util/concurrent/Executors;->newSingleThreadExecutor(Ljava/util/concurrent/ThreadFactory;)Ljava/util/concurrent/ExecutorService;

    move-result-object v0

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->work:Ljava/util/concurrent/ExecutorService;

    .line 36
    new-instance v0, Ltop/someless/beachbuggy/lan/LanHub;

    new-instance v1, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda5;

    invoke-direct {v1}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda5;-><init>()V

    invoke-direct {v0, v1}, Ltop/someless/beachbuggy/lan/LanHub;-><init>(Ljava/util/function/Consumer;)V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->hub:Ltop/someless/beachbuggy/lan/LanHub;

    .line 37
    new-instance v0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    new-instance v1, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda5;

    invoke-direct {v1}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda5;-><init>()V

    const v2, 0xa2f8

    const-wide/16 v3, 0xfa0

    invoke-direct {v0, v2, v3, v4, v1}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;-><init>(IJLjava/util/function/Consumer;)V

    iput-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    return-void
.end method

.method private answer(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V
    .locals 2

    .line 119
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->work:Ljava/util/concurrent/ExecutorService;

    new-instance v1, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;

    invoke-direct {v1, p1, p2}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;-><init>(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    invoke-interface {v0, v1}, Ljava/util/concurrent/ExecutorService;->execute(Ljava/lang/Runnable;)V
    :try_end_0
    .catch Ljava/util/concurrent/RejectedExecutionException; {:try_start_0 .. :try_end_0} :catch_0

    return-void

    .line 128
    :catch_0
    const-string p2, "The app is closing."

    invoke-virtual {p1, p2}, Lcom/getcapacitor/PluginCall;->reject(Ljava/lang/String;)V

    return-void
.end method

.method private holdMulticast()V
    .locals 4

    .line 134
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->hub:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanHub;->running()Z

    move-result v0

    const/4 v1, 0x0

    if-nez v0, :cond_1

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->running()Z

    move-result v0

    if-eqz v0, :cond_0

    goto :goto_0

    :cond_0
    move v0, v1

    goto :goto_1

    :cond_1
    :goto_0
    const/4 v0, 0x1

    .line 135
    :goto_1
    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->multicast:Landroid/net/wifi/WifiManager$MulticastLock;

    if-nez v2, :cond_4

    if-nez v0, :cond_2

    goto :goto_3

    .line 137
    :cond_2
    invoke-virtual {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->getContext()Landroid/content/Context;

    move-result-object v2

    invoke-virtual {v2}, Landroid/content/Context;->getApplicationContext()Landroid/content/Context;

    move-result-object v2

    const-string v3, "wifi"

    invoke-virtual {v2, v3}, Landroid/content/Context;->getSystemService(Ljava/lang/String;)Ljava/lang/Object;

    move-result-object v2

    check-cast v2, Landroid/net/wifi/WifiManager;

    if-nez v2, :cond_3

    goto :goto_3

    .line 139
    :cond_3
    const-string v3, "bbr-lan"

    invoke-virtual {v2, v3}, Landroid/net/wifi/WifiManager;->createMulticastLock(Ljava/lang/String;)Landroid/net/wifi/WifiManager$MulticastLock;

    move-result-object v2

    iput-object v2, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->multicast:Landroid/net/wifi/WifiManager$MulticastLock;

    .line 140
    invoke-virtual {v2, v1}, Landroid/net/wifi/WifiManager$MulticastLock;->setReferenceCounted(Z)V

    :cond_4
    if-eqz v0, :cond_5

    .line 143
    :try_start_0
    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->multicast:Landroid/net/wifi/WifiManager$MulticastLock;

    invoke-virtual {v1}, Landroid/net/wifi/WifiManager$MulticastLock;->isHeld()Z

    move-result v1

    if-nez v1, :cond_5

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->multicast:Landroid/net/wifi/WifiManager$MulticastLock;

    invoke-virtual {v0}, Landroid/net/wifi/WifiManager$MulticastLock;->acquire()V

    return-void

    :catch_0
    move-exception v0

    goto :goto_2

    :cond_5
    if-nez v0, :cond_6

    .line 144
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->multicast:Landroid/net/wifi/WifiManager$MulticastLock;

    invoke-virtual {v0}, Landroid/net/wifi/WifiManager$MulticastLock;->isHeld()Z

    move-result v0

    if-eqz v0, :cond_6

    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->multicast:Landroid/net/wifi/WifiManager$MulticastLock;

    invoke-virtual {v0}, Landroid/net/wifi/WifiManager$MulticastLock;->release()V
    :try_end_0
    .catch Ljava/lang/RuntimeException; {:try_start_0 .. :try_end_0} :catch_0

    return-void

    .line 146
    :goto_2
    new-instance v1, Ljava/lang/StringBuilder;

    const-string v2, "lan: multicast lock: "

    invoke-direct {v1, v2}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {v1, v0}, Ljava/lang/StringBuilder;->append(Ljava/lang/Object;)Ljava/lang/StringBuilder;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v0

    invoke-static {v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->log(Ljava/lang/String;)V

    :cond_6
    :goto_3
    return-void
.end method

.method static synthetic lambda$addresses$5()Lcom/getcapacitor/JSObject;
    .locals 3
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 95
    new-instance v0, Lcom/getcapacitor/JSObject;

    invoke-direct {v0}, Lcom/getcapacitor/JSObject;-><init>()V

    .line 96
    new-instance v1, Lcom/getcapacitor/JSArray;

    invoke-static {}, Ltop/someless/beachbuggy/lan/LanBeacons;->addresses()Ljava/util/List;

    move-result-object v2

    invoke-direct {v1, v2}, Lcom/getcapacitor/JSArray;-><init>(Ljava/util/Collection;)V

    const-string v2, "addresses"

    invoke-virtual {v0, v2, v1}, Lcom/getcapacitor/JSObject;->put(Ljava/lang/String;Ljava/lang/Object;)Lcom/getcapacitor/JSObject;

    return-object v0
.end method

.method static synthetic lambda$answer$7(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V
    .locals 2

    .line 121
    :try_start_0
    invoke-interface {p1}, Ltop/someless/beachbuggy/lan/LanPlugin$Job;->run()Lcom/getcapacitor/JSObject;

    move-result-object p1

    invoke-virtual {p0, p1}, Lcom/getcapacitor/PluginCall;->resolve(Lcom/getcapacitor/JSObject;)V
    :try_end_0
    .catch Ljava/lang/Exception; {:try_start_0 .. :try_end_0} :catch_0

    return-void

    :catch_0
    move-exception p1

    .line 123
    new-instance v0, Ljava/lang/StringBuilder;

    const-string v1, "lan: "

    invoke-direct {v0, v1}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {p0}, Lcom/getcapacitor/PluginCall;->getMethodName()Ljava/lang/String;

    move-result-object v1

    invoke-virtual {v0, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v0

    const-string v1, ": "

    invoke-virtual {v0, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v0

    invoke-virtual {v0, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/Object;)Ljava/lang/StringBuilder;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v0

    invoke-static {v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->log(Ljava/lang/String;)V

    .line 124
    invoke-virtual {p1}, Ljava/lang/Exception;->getMessage()Ljava/lang/String;

    move-result-object v0

    if-eqz v0, :cond_0

    invoke-virtual {p1}, Ljava/lang/Exception;->getMessage()Ljava/lang/String;

    move-result-object v0

    goto :goto_0

    :cond_0
    invoke-virtual {p1}, Ljava/lang/Exception;->toString()Ljava/lang/String;

    move-result-object v0

    :goto_0
    invoke-virtual {p0, v0, p1}, Lcom/getcapacitor/PluginCall;->reject(Ljava/lang/String;Ljava/lang/Exception;)V

    return-void
.end method

.method private synthetic lambda$games$3()Lcom/getcapacitor/JSObject;
    .locals 3
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 69
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->running()Z

    move-result v0

    if-nez v0, :cond_0

    .line 71
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->start()V
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :catch_0

    goto :goto_0

    :catch_0
    move-exception v0

    .line 73
    new-instance v1, Ljava/lang/StringBuilder;

    const-string v2, "lan: finder: "

    invoke-direct {v1, v2}, Ljava/lang/StringBuilder;-><init>(Ljava/lang/String;)V

    invoke-virtual {v0}, Ljava/io/IOException;->getMessage()Ljava/lang/String;

    move-result-object v0

    invoke-virtual {v1, v0}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v0

    invoke-virtual {v0}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v0

    invoke-static {v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->log(Ljava/lang/String;)V

    .line 75
    :goto_0
    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->holdMulticast()V

    .line 77
    :cond_0
    new-instance v0, Lcom/getcapacitor/JSObject;

    invoke-direct {v0}, Lcom/getcapacitor/JSObject;-><init>()V

    .line 78
    new-instance v1, Lcom/getcapacitor/JSArray;

    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    invoke-virtual {v2}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->games()Ljava/util/List;

    move-result-object v2

    invoke-direct {v1, v2}, Lcom/getcapacitor/JSArray;-><init>(Ljava/util/Collection;)V

    const-string v2, "games"

    invoke-virtual {v0, v2, v1}, Lcom/getcapacitor/JSObject;->put(Ljava/lang/String;Ljava/lang/Object;)Lcom/getcapacitor/JSObject;

    return-object v0
.end method

.method private synthetic lambda$handleOnDestroy$6()V
    .locals 1

    .line 106
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->hub:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanHub;->stop()V

    .line 107
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->stop()V

    .line 108
    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->holdMulticast()V

    return-void
.end method

.method private synthetic lambda$hostStart$1()Lcom/getcapacitor/JSObject;
    .locals 4
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 47
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->hub:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanHub;->start()Ltop/someless/beachbuggy/lan/LanHub$Started;

    move-result-object v0

    .line 48
    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->holdMulticast()V

    .line 49
    new-instance v1, Lcom/getcapacitor/JSObject;

    invoke-direct {v1}, Lcom/getcapacitor/JSObject;-><init>()V

    .line 50
    const-string v2, "port"

    iget v3, v0, Ltop/someless/beachbuggy/lan/LanHub$Started;->port:I

    invoke-virtual {v1, v2, v3}, Lcom/getcapacitor/JSObject;->put(Ljava/lang/String;I)Lcom/getcapacitor/JSObject;

    .line 51
    const-string v2, "token"

    iget-object v0, v0, Ltop/someless/beachbuggy/lan/LanHub$Started;->token:Ljava/lang/String;

    invoke-virtual {v1, v2, v0}, Lcom/getcapacitor/JSObject;->put(Ljava/lang/String;Ljava/lang/String;)Lcom/getcapacitor/JSObject;

    .line 52
    new-instance v0, Lcom/getcapacitor/JSArray;

    invoke-static {}, Ltop/someless/beachbuggy/lan/LanBeacons;->addresses()Ljava/util/List;

    move-result-object v2

    invoke-direct {v0, v2}, Lcom/getcapacitor/JSArray;-><init>(Ljava/util/Collection;)V

    const-string v2, "addresses"

    invoke-virtual {v1, v2, v0}, Lcom/getcapacitor/JSObject;->put(Ljava/lang/String;Ljava/lang/Object;)Lcom/getcapacitor/JSObject;

    return-object v1
.end method

.method private synthetic lambda$hostStop$2()Lcom/getcapacitor/JSObject;
    .locals 1
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 60
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->hub:Ltop/someless/beachbuggy/lan/LanHub;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanHub;->stop()V

    .line 61
    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->holdMulticast()V

    .line 62
    new-instance v0, Lcom/getcapacitor/JSObject;

    invoke-direct {v0}, Lcom/getcapacitor/JSObject;-><init>()V

    return-object v0
.end method

.method static synthetic lambda$new$0(Ljava/lang/Runnable;)Ljava/lang/Thread;
    .locals 2

    .line 35
    new-instance v0, Ljava/lang/Thread;

    const-string v1, "lan-plugin"

    invoke-direct {v0, p0, v1}, Ljava/lang/Thread;-><init>(Ljava/lang/Runnable;Ljava/lang/String;)V

    return-object v0
.end method

.method private synthetic lambda$stopLooking$4()Lcom/getcapacitor/JSObject;
    .locals 1
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 86
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->finder:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    invoke-virtual {v0}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->stop()V

    .line 87
    invoke-direct {p0}, Ltop/someless/beachbuggy/lan/LanPlugin;->holdMulticast()V

    .line 88
    new-instance v0, Lcom/getcapacitor/JSObject;

    invoke-direct {v0}, Lcom/getcapacitor/JSObject;-><init>()V

    return-object v0
.end method

.method private static log(Ljava/lang/String;)V
    .locals 1

    .line 151
    const-string v0, "Lan"

    invoke-static {v0, p0}, Landroid/util/Log;->i(Ljava/lang/String;Ljava/lang/String;)I

    return-void
.end method


# virtual methods
.method public addresses(Lcom/getcapacitor/PluginCall;)V
    .locals 1
    .annotation runtime Lcom/getcapacitor/PluginMethod;
    .end annotation

    .line 94
    new-instance v0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda3;

    invoke-direct {v0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda3;-><init>()V

    invoke-direct {p0, p1, v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->answer(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    return-void
.end method

.method public games(Lcom/getcapacitor/PluginCall;)V
    .locals 1
    .annotation runtime Lcom/getcapacitor/PluginMethod;
    .end annotation

    .line 68
    new-instance v0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda1;

    invoke-direct {v0, p0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda1;-><init>(Ltop/someless/beachbuggy/lan/LanPlugin;)V

    invoke-direct {p0, p1, v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->answer(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    return-void
.end method

.method protected handleOnDestroy()V
    .locals 2

    .line 105
    :try_start_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->work:Ljava/util/concurrent/ExecutorService;

    new-instance v1, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda8;

    invoke-direct {v1, p0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda8;-><init>(Ltop/someless/beachbuggy/lan/LanPlugin;)V

    invoke-interface {v0, v1}, Ljava/util/concurrent/ExecutorService;->execute(Ljava/lang/Runnable;)V
    :try_end_0
    .catch Ljava/util/concurrent/RejectedExecutionException; {:try_start_0 .. :try_end_0} :catch_0

    .line 113
    :catch_0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin;->work:Ljava/util/concurrent/ExecutorService;

    invoke-interface {v0}, Ljava/util/concurrent/ExecutorService;->shutdown()V

    return-void
.end method

.method public hostStart(Lcom/getcapacitor/PluginCall;)V
    .locals 1
    .annotation runtime Lcom/getcapacitor/PluginMethod;
    .end annotation

    .line 46
    new-instance v0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda6;

    invoke-direct {v0, p0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda6;-><init>(Ltop/someless/beachbuggy/lan/LanPlugin;)V

    invoke-direct {p0, p1, v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->answer(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    return-void
.end method

.method public hostStop(Lcom/getcapacitor/PluginCall;)V
    .locals 1
    .annotation runtime Lcom/getcapacitor/PluginMethod;
    .end annotation

    .line 59
    new-instance v0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda7;

    invoke-direct {v0, p0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda7;-><init>(Ltop/someless/beachbuggy/lan/LanPlugin;)V

    invoke-direct {p0, p1, v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->answer(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    return-void
.end method

.method public stopLooking(Lcom/getcapacitor/PluginCall;)V
    .locals 1
    .annotation runtime Lcom/getcapacitor/PluginMethod;
    .end annotation

    .line 85
    new-instance v0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda2;

    invoke-direct {v0, p0}, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda2;-><init>(Ltop/someless/beachbuggy/lan/LanPlugin;)V

    invoke-direct {p0, p1, v0}, Ltop/someless/beachbuggy/lan/LanPlugin;->answer(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    return-void
.end method
