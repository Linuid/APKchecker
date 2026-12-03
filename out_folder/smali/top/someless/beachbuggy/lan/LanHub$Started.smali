.class public final Ltop/someless/beachbuggy/lan/LanHub$Started;
.super Ljava/lang/Object;
.source "LanHub.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingClass;
    value = Ltop/someless/beachbuggy/lan/LanHub;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x19
    name = "Started"
.end annotation


# instance fields
.field public final port:I

.field public final token:Ljava/lang/String;


# direct methods
.method constructor <init>(ILjava/lang/String;)V
    .locals 0

    .line 84
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 85
    iput p1, p0, Ltop/someless/beachbuggy/lan/LanHub$Started;->port:I

    .line 86
    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanHub$Started;->token:Ljava/lang/String;

    return-void
.end method
