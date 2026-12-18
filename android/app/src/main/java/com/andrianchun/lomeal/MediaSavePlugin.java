package com.andrianchun.lomeal;

import android.Manifest;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "MediaSave",
    permissions = {
        @Permission(
            alias = "storage",
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class MediaSavePlugin extends Plugin {

    @PluginMethod
    public void saveImage(PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 == null || base64.trim().isEmpty()) {
            call.reject("Data gambar kosong.");
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
                requestPermissionForAlias("storage", call, "storagePermissionCallback");
                return;
            }
        }

        writeImageToGallery(call);
    }

    @PermissionCallback
    private void storagePermissionCallback(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) {
            writeImageToGallery(call);
        } else {
            call.reject("Izin penyimpanan ditolak.");
        }
    }

    private void writeImageToGallery(PluginCall call) {
        String base64 = call.getString("base64");
        String mimeType = call.getString("mimeType", "image/jpeg");
        String fileName = call.getString("fileName", "lomeal-" + System.currentTimeMillis() + ".jpg");

        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/LoMeal");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                Uri uri = getContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Gagal membuat berkas di galeri.");
                    return;
                }
                try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                    if (out == null) {
                        call.reject("Gagal menulis ke galeri.");
                        return;
                    }
                    out.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                getContext().getContentResolver().update(uri, values, null, null);

                JSObject ret = new JSObject();
                ret.put("uri", uri.toString());
                call.resolve(ret);
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "LoMeal");
                if (!dir.exists() && !dir.mkdirs()) {
                    call.reject("Gagal membuat folder Pictures/LoMeal.");
                    return;
                }
                File outFile = new File(dir, fileName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                }
                MediaScannerConnection.scanFile(getContext(), new String[]{ outFile.getAbsolutePath() }, new String[]{ mimeType }, null);
                JSObject ret = new JSObject();
                ret.put("uri", Uri.fromFile(outFile).toString());
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Gagal menyimpan gambar: " + e.getMessage());
        }
    }
}
