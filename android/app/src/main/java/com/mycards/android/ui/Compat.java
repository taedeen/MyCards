package com.mycards.android.ui;

import android.annotation.TargetApi;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;

/**
 * Android 5.1 (API 22) and up. Each call uses the newer way where the phone has it and the older one where it
 * doesn't; lint fails the build on any newer call made outside a check like these.
 */
final class Compat {
    private Compat() {
    }

    /**
     * Keeps the content clear of the status bar, navigation bar and keyboard. Needed from Android 15, which draws
     * every app edge to edge; before that, the window already does it.
     */
    static void padForSystemBars(View root) {
        if (Build.VERSION.SDK_INT < 35)
            return;       // the window fits the bars and resizes for the keyboard itself
        root.setOnApplyWindowInsetsListener(Compat::fitBars);
        root.requestApplyInsets();
    }

    @TargetApi(35)
    private static WindowInsets fitBars(View v, WindowInsets insets) {
        android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                | WindowInsets.Type.displayCutout());
        v.setPadding(i.left, i.top, i.right, i.bottom);
        return WindowInsets.CONSUMED;
    }

    /** Marks a title as a heading for screen readers (Android 9+; older ones read it as text). */
    static void heading(View v) {
        if (Build.VERSION.SDK_INT >= 28)
            v.setAccessibilityHeading(true);
    }
}
