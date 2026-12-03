.class public final synthetic Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;
.super Ljava/lang/Object;
.source "D8$$SyntheticClass"

# interfaces
.implements Ljava/lang/Runnable;


# instance fields
.field public final synthetic f$0:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

.field public final synthetic f$1:Lorg/java_websocket/WebSocket;

.field public final synthetic f$2:[B


# direct methods
.method public synthetic constructor <init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;[B)V
    .locals 0

    .line 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;->f$0:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;->f$1:Lorg/java_websocket/WebSocket;

    iput-object p3, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;->f$2:[B

    return-void
.end method


# virtual methods
.method public final run()V
    .locals 3

    .line 0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;->f$0:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;->f$1:Lorg/java_websocket/WebSocket;

    iget-object v2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda11;->f$2:[B

    invoke-static {v0, v1, v2}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->$r8$lambda$dhWudo2ak626U6-QtCB0nuzRmSo(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;[B)V

    return-void
.end method
