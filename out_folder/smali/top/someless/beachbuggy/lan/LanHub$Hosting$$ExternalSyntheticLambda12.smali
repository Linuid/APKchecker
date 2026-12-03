.class public final synthetic Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;
.super Ljava/lang/Object;
.source "D8$$SyntheticClass"

# interfaces
.implements Ljava/lang/Runnable;


# instance fields
.field public final synthetic f$0:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

.field public final synthetic f$1:Lorg/java_websocket/WebSocket;


# direct methods
.method public synthetic constructor <init>(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;)V
    .locals 0

    .line 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;->f$0:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;->f$1:Lorg/java_websocket/WebSocket;

    return-void
.end method


# virtual methods
.method public final run()V
    .locals 2

    .line 0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;->f$0:Ltop/someless/beachbuggy/lan/LanHub$Hosting;

    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanHub$Hosting$$ExternalSyntheticLambda12;->f$1:Lorg/java_websocket/WebSocket;

    invoke-static {v0, v1}, Ltop/someless/beachbuggy/lan/LanHub$Hosting;->$r8$lambda$xrcP58AM2d5BQDKK_dFPhepzX3U(Ltop/someless/beachbuggy/lan/LanHub$Hosting;Lorg/java_websocket/WebSocket;)V

    return-void
.end method
