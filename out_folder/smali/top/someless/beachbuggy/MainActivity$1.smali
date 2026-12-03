.class Ltop/someless/beachbuggy/MainActivity$1;
.super Landroidx/activity/OnBackPressedCallback;
.source "MainActivity.java"


# annotations
.annotation system Ldalvik/annotation/EnclosingMethod;
    value = Ltop/someless/beachbuggy/MainActivity;->onCreate(Landroid/os/Bundle;)V
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x0
    name = null
.end annotation


# instance fields
.field final synthetic this$0:Ltop/someless/beachbuggy/MainActivity;


# direct methods
.method public static synthetic $r8$lambda$mi5QXYq6vZBTwd55WMQC3CgWC_E(Ltop/someless/beachbuggy/MainActivity$1;Ljava/lang/String;)V
    .locals 0

    invoke-direct {p0, p1}, Ltop/someless/beachbuggy/MainActivity$1;->lambda$handleOnBackPressed$0(Ljava/lang/String;)V

    return-void
.end method

.method constructor <init>(Ltop/someless/beachbuggy/MainActivity;Z)V
    .locals 0
    .annotation system Ldalvik/annotation/MethodParameters;
        accessFlags = {
            0x8010,
            0x0
        }
        names = {
            null,
            null
        }
    .end annotation

    .line 60
    iput-object p1, p0, Ltop/someless/beachbuggy/MainActivity$1;->this$0:Ltop/someless/beachbuggy/MainActivity;

    invoke-direct {p0, p2}, Landroidx/activity/OnBackPressedCallback;-><init>(Z)V

    return-void
.end method

.method private synthetic lambda$handleOnBackPressed$0(Ljava/lang/String;)V
    .locals 1

    .line 69
    const-string v0, "\"leave\""

    invoke-virtual {v0, p1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    move-result p1

    if-eqz p1, :cond_0

    iget-object p1, p0, Ltop/someless/beachbuggy/MainActivity$1;->this$0:Ltop/someless/beachbuggy/MainActivity;

    const/4 v0, 0x1

    invoke-virtual {p1, v0}, Ltop/someless/beachbuggy/MainActivity;->moveTaskToBack(Z)Z

    :cond_0
    return-void
.end method


# virtual methods
.method public handleOnBackPressed()V
    .locals 3

    .line 63
    iget-object v0, p0, Ltop/someless/beachbuggy/MainActivity$1;->this$0:Ltop/someless/beachbuggy/MainActivity;

    invoke-static {v0}, Ltop/someless/beachbuggy/MainActivity;->-$$Nest$mwebView(Ltop/someless/beachbuggy/MainActivity;)Landroid/webkit/WebView;

    move-result-object v0

    if-nez v0, :cond_0

    .line 65
    iget-object v0, p0, Ltop/someless/beachbuggy/MainActivity$1;->this$0:Ltop/someless/beachbuggy/MainActivity;

    const/4 v1, 0x1

    invoke-virtual {v0, v1}, Ltop/someless/beachbuggy/MainActivity;->moveTaskToBack(Z)Z

    return-void

    .line 68
    :cond_0
    new-instance v1, Ltop/someless/beachbuggy/MainActivity$1$$ExternalSyntheticLambda0;

    invoke-direct {v1, p0}, Ltop/someless/beachbuggy/MainActivity$1$$ExternalSyntheticLambda0;-><init>(Ltop/someless/beachbuggy/MainActivity$1;)V

    const-string v2, "(function () {  var bbr = window.bbr;  if (!bbr || !bbr.input) return \'leave\';  var home = bbr.home;  if (home && home.active && !(home.messageBox && home.messageBox.isOpen)) return \'leave\';  bbr.input.dispatchEvent(new CustomEvent(\'command\', { detail: \'back\' }));  return \'game\';})()"

    invoke-virtual {v0, v2, v1}, Landroid/webkit/WebView;->evaluateJavascript(Ljava/lang/String;Landroid/webkit/ValueCallback;)V

    return-void
.end method
