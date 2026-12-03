.class final Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;
.super Ljava/lang/Object;
.source "LanBeacons.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Ltop/someless/beachbuggy/lan/LanBeacons$Finder;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x1a
    name = "Heard"
.end annotation


# instance fields
.field final at:J

.field final game:Lorg/json/JSONObject;


# direct methods
.method constructor <init>(JLorg/json/JSONObject;)V
    .locals 0

    .line 159
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 160
    iput-wide p1, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;->at:J

    .line 161
    iput-object p3, p0, Ltop/someless/beachbuggy/lan/LanBeacons$Finder$Heard;->game:Lorg/json/JSONObject;

    return-void
.end method
