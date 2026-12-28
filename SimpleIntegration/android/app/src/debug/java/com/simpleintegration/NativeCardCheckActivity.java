package com.simpleintegration;

import android.app.Activity;
import android.os.Bundle;
import android.widget.FrameLayout;

// Debug-only host for native Card instrumentation; it is not a checkout screen.
public final class NativeCardCheckActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(new FrameLayout(this));
    }
}
