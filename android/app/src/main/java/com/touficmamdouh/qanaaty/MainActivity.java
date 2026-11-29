package com.touficmamdouh.qanaaty;

import android.os.Bundle;
import android.content.res.Configuration;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import app.qanaaty.platform.LibraryPlugin;
import app.qanaaty.platform.MediaPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(LibraryPlugin.class);
        registerPlugin(MediaPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        MediaPlugin.onHostPictureInPictureChanged(isInPictureInPictureMode);
    }
}
