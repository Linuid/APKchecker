.class final Ltop/someless/beachbuggy/lan/LanHub$Player;
.super Ljava/lang/Object;
.source "LanHub.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Ltop/someless/beachbuggy/lan/LanHub;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x1a
    name = "Player"
.end annotation


# instance fields
.field final address:Ljava/lang/String;

.field volatile heardAt:J

.field id:J

.field final ws:Lorg/java_websocket/WebSocket;


# direct methods
.method constructor <init>(Lorg/java_websocket/WebSocket;Ljava/lang/String;)V
    .locals 2

    .line 148
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 146
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    move-result-wide v0

    iput-wide v0, p0, Ltop/someless/beachbuggy/lan/LanHub$Player;->heardAt:J

    .line 149
    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Player;->ws:Lorg/java_websocket/WebSocket;

    .line 150
    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanHub$Player;->address:Ljava/lang/String;

    return-void
.end method
