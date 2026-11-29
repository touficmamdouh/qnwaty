package com.touficmamdouh.qanaaty;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import app.qanaaty.platform.LibraryPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LibraryPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
