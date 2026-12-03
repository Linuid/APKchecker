.class public Ltop/someless/beachbuggy/MainActivity;
.super Lcom/getcapacitor/BridgeActivity;
.source "MainActivity.java"


# static fields
.field private static final BACK_JS:Ljava/lang/String; = "(function () {  var bbr = window.bbr;  if (!bbr || !bbr.input) return \'leave\';  var home = bbr.home;  if (home && home.active && !(home.messageBox && home.messageBox.isOpen)) return \'leave\';  bbr.input.dispatchEvent(new CustomEvent(\'command\', { detail: \'back\' }));  return \'game\';})()"


# direct methods
.method static bridge synthetic -$$Nest$mwebView(Ltop/someless/beachbuggy/MainActivity;)Landroid/webkit/WebView;
    .locals 0

    invoke-direct {p0}, Ltop/someless/beachbuggy/MainActivity;->webView()Landroid/webkit/WebView;

    move-result-object p0

    return-object p0
.end method

.method public constructor <init>()V
    .locals 0

    .line 23
    invoke-direct {p0}, Lcom/getcapacitor/BridgeActivity;-><init>()V

    return-void
.end method

.method private immersive()V
    .locals 2

    .line 97
    invoke-virtual {p0}, Ltop/someless/beachbuggy/MainActivity;->getWindow()Landroid/view/Window;

    move-result-object v0

    .line 98
    invoke-virtual {v0}, Landroid/view/Window;->getDecorView()Landroid/view/View;

    move-result-object v1

    invoke-static {v0, v1}, Landroidx/core/view/WindowCompat;->getInsetsController(Landroid/view/Window;Landroid/view/View;)Landroidx/core/view/WindowInsetsControllerCompat;

    move-result-object v0

    const/4 v1, 0x2

    .line 99
    invoke-virtual {v0, v1}, Landroidx/core/view/WindowInsetsControllerCompat;->setSystemBarsBehavior(I)V

    .line 100
    invoke-static {}, Landroidx/core/view/WindowInsetsCompat$Type;->systemBars()I

    move-result v1

    invoke-virtual {v0, v1}, Landroidx/core/view/WindowInsetsControllerCompat;->hide(I)V

    return-void
.end method

.method private javascript(Ljava/lang/String;)V
    .locals 2

    .line 108
    invoke-direct {p0}, Ltop/someless/beachbuggy/MainActivity;->webView()Landroid/webkit/WebView;

    move-result-object v0

    if-eqz v0, :cond_0

    const/4 v1, 0x0

    .line 109
    invoke-virtual {v0, p1, v1}, Landroid/webkit/WebView;->evaluateJavascript(Ljava/lang/String;Landroid/webkit/ValueCallback;)V

    :cond_0
    return-void
.end method

.method private webView()Landroid/webkit/WebView;
    .locals 1

    .line 104
    iget-object v0, p0, Ltop/someless/beachbuggy/MainActivity;->bridge:Lcom/getcapacitor/Bridge;

    if-eqz v0, :cond_0

    iget-object v0, p0, Ltop/someless/beachbuggy/MainActivity;->bridge:Lcom/getcapacitor/Bridge;

    invoke-virtual {v0}, Lcom/getcapacitor/Bridge;->getWebView()Landroid/webkit/WebView;

    move-result-object v0

    return-object v0

    :cond_0
    const/4 v0, 0x0

    return-object v0
.end method


# virtual methods
.method protected onCreate(Landroid/os/Bundle;)V
    .locals 4

    .line 44
    const-class v0, Ltop/someless/beachbuggy/lan/LanPlugin;

    invoke-virtual {p0, v0}, Ltop/someless/beachbuggy/MainActivity;->registerPlugin(Ljava/lang/Class;)V

    .line 45
    invoke-super {p0, p1}, Lcom/getcapacitor/BridgeActivity;->onCreate(Landroid/os/Bundle;)V

    .line 46
    invoke-virtual {p0}, Ltop/someless/beachbuggy/MainActivity;->getWindow()Landroid/view/Window;

    move-result-object p1

    const/16 v0, 0x80

    .line 47
    invoke-virtual {p1, v0}, Landroid/view/Window;->addFlags(I)V

    const/4 v0, 0x0

    .line 48
    invoke-static {p1, v0}, Landroidx/core/view/WindowCompat;->setDecorFitsSystemWindows(Landroid/view/Window;Z)V

    .line 49
    sget v1, Landroid/os/Build$VERSION;->SDK_INT:I

    const/16 v2, 0x1e

    const/4 v3, 0x1

    if-lt v1, v2, :cond_0

    .line 50
    invoke-virtual {p1}, Landroid/view/Window;->getAttributes()Landroid/view/WindowManager$LayoutParams;

    move-result-object p1

    const/4 v1, 0x3

    iput v1, p1, Landroid/view/WindowManager$LayoutParams;->layoutInDisplayCutoutMode:I

    goto :goto_0

    .line 51
    :cond_0
    sget v1, Landroid/os/Build$VERSION;->SDK_INT:I

    const/16 v2, 0x1c

    if-lt v1, v2, :cond_1

    .line 52
    invoke-virtual {p1}, Landroid/view/Window;->getAttributes()Landroid/view/WindowManager$LayoutParams;

    move-result-object p1

    iput v3, p1, Landroid/view/WindowManager$LayoutParams;->layoutInDisplayCutoutMode:I

    .line 54
    :cond_1
    :goto_0
    invoke-direct {p0}, Ltop/someless/beachbuggy/MainActivity;->webView()Landroid/webkit/WebView;

    move-result-object p1

    if-eqz p1, :cond_2

    .line 57
    invoke-virtual {p1}, Landroid/webkit/WebView;->getSettings()Landroid/webkit/WebSettings;

    move-result-object p1

    invoke-virtual {p1, v0}, Landroid/webkit/WebSettings;->setMediaPlaybackRequiresUserGesture(Z)V

    .line 59
    :cond_2
    invoke-direct {p0}, Ltop/someless/beachbuggy/MainActivity;->immersive()V

    .line 60
    invoke-virtual {p0}, Ltop/someless/beachbuggy/MainActivity;->getOnBackPressedDispatcher()Landroidx/activity/OnBackPressedDispatcher;

    move-result-object p1

    new-instance v0, Ltop/someless/beachbuggy/MainActivity$1;

    invoke-direct {v0, p0, v3}, Ltop/someless/beachbuggy/MainActivity$1;-><init>(Ltop/someless/beachbuggy/MainActivity;Z)V

    invoke-virtual {p1, p0, v0}, Landroidx/activity/OnBackPressedDispatcher;->addCallback(Landroidx/lifecycle/LifecycleOwner;Landroidx/activity/OnBackPressedCallback;)V

    return-void
.end method

.method public onPause()V
    .locals 1

    .line 85
    const-string v0, "window.Howler && Howler.mute(true)"

    invoke-direct {p0, v0}, Ltop/someless/beachbuggy/MainActivity;->javascript(Ljava/lang/String;)V

    .line 86
    invoke-super {p0}, Lcom/getcapacitor/BridgeActivity;->onPause()V

    return-void
.end method

.method public onResume()V
    .locals 1

    .line 77
    invoke-super {p0}, Lcom/getcapacitor/BridgeActivity;->onResume()V

    .line 78
    invoke-direct {p0}, Ltop/someless/beachbuggy/MainActivity;->immersive()V

    .line 79
    const-string v0, "window.Howler && Howler.mute(false)"

    invoke-direct {p0, v0}, Ltop/someless/beachbuggy/MainActivity;->javascript(Ljava/lang/String;)V

    return-void
.end method

.method public onWindowFocusChanged(Z)V
    .locals 0

    .line 91
    invoke-super {p0, p1}, Lcom/getcapacitor/BridgeActivity;->onWindowFocusChanged(Z)V

    if-eqz p1, :cond_0

    .line 92
    invoke-direct {p0}, Ltop/someless/beachbuggy/MainActivity;->immersive()V

    :cond_0
    return-void
.end method
