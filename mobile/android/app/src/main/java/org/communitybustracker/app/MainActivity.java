package org.communitybustracker.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin, which no npm package registers for it.
        registerPlugin(BusWatchPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
