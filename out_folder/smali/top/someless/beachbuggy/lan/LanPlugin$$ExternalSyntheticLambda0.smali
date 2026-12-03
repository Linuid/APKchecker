.class public final synthetic Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;
.super Ljava/lang/Object;
.source "D8$$SyntheticClass"

# interfaces
.implements Ljava/lang/Runnable;


# instance fields
.field public final synthetic f$0:Lcom/getcapacitor/PluginCall;

.field public final synthetic f$1:Ltop/someless/beachbuggy/lan/LanPlugin$Job;


# direct methods
.method public synthetic constructor <init>(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V
    .locals 0

    .line 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    iput-object p1, p0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;->f$0:Lcom/getcapacitor/PluginCall;

    iput-object p2, p0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;->f$1:Ltop/someless/beachbuggy/lan/LanPlugin$Job;

    return-void
.end method


# virtual methods
.method public final run()V
    .locals 2

    .line 0
    iget-object v0, p0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;->f$0:Lcom/getcapacitor/PluginCall;

    iget-object v1, p0, Ltop/someless/beachbuggy/lan/LanPlugin$$ExternalSyntheticLambda0;->f$1:Ltop/someless/beachbuggy/lan/LanPlugin$Job;

    invoke-static {v0, v1}, Ltop/someless/beachbuggy/lan/LanPlugin;->lambda$answer$7(Lcom/getcapacitor/PluginCall;Ltop/someless/beachbuggy/lan/LanPlugin$Job;)V

    return-void
.end method
