package com.simpleintegration;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

@RunWith(AndroidJUnit4.class)
public class DebugReceiverCompatibilityTest {
  private Context application() {
    assumeTrue(BuildConfig.DEBUG && Build.VERSION.SDK_INT >= 34);
    Context context = InstrumentationRegistry.getInstrumentation()
        .getTargetContext().getApplicationContext();
    assumeTrue(context.getApplicationInfo().targetSdkVersion >= 34);
    return context;
  }

  @Test
  public void reactNativeReloadReceiverCanRegisterOnAndroid14() {
    Context context = application();
    BroadcastReceiver receiver = new BroadcastReceiver() {
      @Override public void onReceive(Context context, Intent intent) { }
    };
    context.registerReceiver(receiver,
        new IntentFilter(context.getPackageName() + ".RELOAD_APP_ACTION"));
    context.unregisterReceiver(receiver);
  }

  @Test
  public void unrelatedReceiversStillRequireExplicitFlags() {
    Context context = application();
    BroadcastReceiver receiver = new BroadcastReceiver() {
      @Override public void onReceive(Context context, Intent intent) { }
    };
    try {
      context.registerReceiver(receiver, new IntentFilter("com.simpleintegration.INTERNAL_TEST"));
      context.unregisterReceiver(receiver);
      fail("Unrelated receivers must retain Android's export-flag requirement");
    } catch (SecurityException expected) {
      // Only the legacy Debug reload receiver receives compatibility handling.
    }
  }

  @Test
  public void systemStickyBroadcastKeepsItsPlatformBehavior() {
    Context context = application();
    Intent battery = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
    assertNotNull(battery);
    assertEquals(Intent.ACTION_BATTERY_CHANGED, battery.getAction());
  }
}
