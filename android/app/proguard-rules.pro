# Keep annotations and generic signatures needed by WebView JS bridge
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Keep all @JavascriptInterface methods across the app
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep AndroidBridge class and public/annotated members intact for R8
-keep class com.codeandcafe.blog.bridge.** { *; }
-keepclassmembers class com.codeandcafe.blog.bridge.** { *; }
