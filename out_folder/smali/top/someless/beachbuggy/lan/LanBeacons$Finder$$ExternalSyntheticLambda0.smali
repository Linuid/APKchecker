.class public final synthetic Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;
.super Ljava/lang/Object;
.source "D8$$SyntheticClass"

# interfaces
.implements Ljava/lang/Runnable;


# instance fields
.field public final synthetic f$0:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

.field public final synthetic f$1:Ljava/nio/channels/DatagramChannel;


# direct methods
.method public synthetic constructor <init>(Ltop/someless/beachbuggy/lan/LanBeacons$Finder;Ljava/nio/channels/DatagramChannel;)V
    .locals 0

    .line 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;->f$0:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;->f$1:Ljava/nio/channels/DatagramChannel;

    return-void
.end method


# virtual methods
.method public final run()V
    .locals 2

    .line 0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;->f$0:Ltop/someless/beachbuggy/lan/LanBeacons$Finder;

    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$$ExternalSyntheticLambda0;->f$1:Ljava/nio/channels/DatagramChannel;

    invoke-static {v0, v1}, Ltop/someless/beachbuggy/lan/LanBeacons$Finder;->$r8$lambda$K5AC0lnQsvwZ01FhlljIyIUHYXg(Ltop/someless/beachbuggy/lan/LanBeacons$Finder;Ljava/nio/channels/DatagramChannel;)V

    return-void
.end method
