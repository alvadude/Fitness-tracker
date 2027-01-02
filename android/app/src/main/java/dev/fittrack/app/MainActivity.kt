package dev.fittrack.app

import android.os.Bundle
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.PermissionController
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private lateinit var healthPermissionLauncher: ActivityResultLauncher<Set<String>>
    private var pendingPermissionCallback: ((Set<String>) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(FitTrackHealthConnectPlugin::class.java)
        super.onCreate(savedInstanceState)

        healthPermissionLauncher = registerForActivityResult(
            PermissionController.createRequestPermissionResultContract()
        ) { granted ->
            val callback = pendingPermissionCallback
            pendingPermissionCallback = null
            callback?.invoke(granted)
        }
    }

    fun launchHealthConnectPermissions(
        permissions: Set<String>,
        onResult: (Set<String>) -> Unit
    ) {
        pendingPermissionCallback = onResult
        healthPermissionLauncher.launch(permissions)
    }
}
