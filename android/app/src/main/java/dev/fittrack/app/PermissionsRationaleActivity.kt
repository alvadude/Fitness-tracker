package dev.fittrack.app

import android.graphics.Color
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class PermissionsRationaleActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#090d16"))
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(56, 84, 56, 64)
        }

        val title = TextView(this).apply {
            text = "FitTrack — Health Connect Data Access"
            textSize = 20f
            setTextColor(Color.parseColor("#f8fafc"))
            setPadding(0, 0, 0, 24)
        }

        val body = TextView(this).apply {
            text = """
                FitTrack reads your Mi Fitness Health Connect activity metrics (steps, active and total calories burned, sleep duration, and cardio workouts) to display your daily calorie budget and training progress inside your personal FitTrack log.

                • Data stays stored locally on your device.
                • If you enable Cloud Sync with your own Household Sync Code, synced entries are backed up only to your private Cloudflare D1 instance.
                • FitTrack does not sell, share, or send your health data to third-party advertisers.
            """.trimIndent()
            textSize = 15f
            setLineSpacing(6f, 1.15f)
            setTextColor(Color.parseColor("#cbd5e1"))
            setPadding(0, 0, 0, 40)
        }

        val closeBtn = Button(this).apply {
            text = "Close"
            setTextColor(Color.parseColor("#090d16"))
            setBackgroundColor(Color.parseColor("#10b981"))
            gravity = Gravity.CENTER
            setOnClickListener { finish() }
        }

        container.addView(title)
        container.addView(body)
        container.addView(closeBtn)
        scroll.addView(container)
        setContentView(scroll)
    }
}
