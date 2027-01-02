package dev.fittrack.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BasalMetabolicRateRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.BodyWaterMassRecord
import androidx.health.connect.client.records.BoneMassRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.LeanBodyMassRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt
import kotlin.math.roundToLong

@CapacitorPlugin(name = "FitTrackHealthConnect")
class FitTrackHealthConnectPlugin : Plugin() {

    private val pluginScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    companion object {
        private const val PROVIDER_PACKAGE_NAME = "com.google.android.apps.healthdata"
        private val ISO_DATE_FMT: DateTimeFormatter = DateTimeFormatter.ISO_LOCAL_DATE

        val REQUIRED_PERMISSIONS: Set<String> = setOf(
            HealthPermission.getReadPermission(StepsRecord::class),
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(ExerciseSessionRecord::class),
            HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(WeightRecord::class),
            HealthPermission.getReadPermission(BodyFatRecord::class),
            HealthPermission.getReadPermission(LeanBodyMassRecord::class),
            HealthPermission.getReadPermission(BoneMassRecord::class),
            HealthPermission.getReadPermission(BodyWaterMassRecord::class),
            HealthPermission.getReadPermission(BasalMetabolicRateRecord::class)
        )
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        pluginScope.cancel()
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val sdkStatus = HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE_NAME)
        val statusLabel = when (sdkStatus) {
            HealthConnectClient.SDK_AVAILABLE -> "available"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "provider_update_required"
            else -> "unavailable"
        }

        if (sdkStatus != HealthConnectClient.SDK_AVAILABLE) {
            val ret = JSObject()
            ret.put("available", false)
            ret.put("status", statusLabel)
            ret.put("grantedPermissions", JSArray())
            ret.put("allGranted", false)
            call.resolve(ret)
            return
        }

        pluginScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                val grantedArray = JSArray()
                granted.forEach { grantedArray.put(it) }

                val ret = JSObject()
                ret.put("available", true)
                ret.put("status", statusLabel)
                ret.put("grantedPermissions", grantedArray)
                ret.put("allGranted", granted.containsAll(REQUIRED_PERMISSIONS))
                ret.put("hasAnyPermission", REQUIRED_PERMISSIONS.any { granted.contains(it) })
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject("Failed to check Health Connect status: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        val sdkStatus = HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE_NAME)
        if (sdkStatus != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available on this device (status=$sdkStatus).")
            return
        }

        val mainActivity = activity as? MainActivity
        if (mainActivity == null) {
            call.reject("Unable to access MainActivity for Health Connect permission prompt.")
            return
        }

        mainActivity.runOnUiThread {
            try {
                mainActivity.launchHealthConnectPermissions(REQUIRED_PERMISSIONS) { granted ->
                    val grantedArray = JSArray()
                    granted.forEach { grantedArray.put(it) }

                    val ret = JSObject()
                    ret.put("grantedPermissions", grantedArray)
                    ret.put("allGranted", granted.containsAll(REQUIRED_PERMISSIONS))
                    ret.put("hasAnyPermission", REQUIRED_PERMISSIONS.any { granted.contains(it) })
                    call.resolve(ret)
                }
            } catch (e: Exception) {
                call.reject("Failed to open Health Connect permissions: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun openHealthConnectSettings(call: PluginCall) {
        try {
            val sdkStatus = HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE_NAME)
            val intent = if (sdkStatus == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
                Intent(Intent.ACTION_VIEW).apply {
                    data = Uri.parse("market://details?id=$PROVIDER_PACKAGE_NAME&url=healthconnect%3A%2F%2Fonboarding")
                    setPackage("com.android.vending")
                    putExtra("overlay", true)
                    putExtra("callerId", context.packageName)
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                Intent("android.health.connect.action.HEALTH_HOME_SETTINGS")
            } else {
                Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            try {
                val fallback = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallback)
                call.resolve(JSObject().put("opened", true))
            } catch (inner: Exception) {
                call.reject("Could not open Health Connect settings: ${inner.message}", inner)
            }
        }
    }

    @PluginMethod
    fun syncRecentData(call: PluginCall) {
        val sdkStatus = HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE_NAME)
        if (sdkStatus != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available on this device.")
            return
        }

        val days = (call.getInt("days") ?: 14).coerceIn(1, 30)
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val startDate = today.minusDays((days - 1).toLong())
        val startLocalDateTime = startDate.atStartOfDay()
        val endLocalDateTime = today.plusDays(1).atStartOfDay()
        val startInstant = startLocalDateTime.atZone(zone).toInstant()
        val endInstant = Instant.now()

        pluginScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()

                val dailyStepsArray = JSArray()
                val dailyActiveCaloriesArray = JSArray()
                val dailyTotalCaloriesArray = JSArray()
                val sleepArray = JSArray()
                val cardioArray = JSArray()
                val weighInsArray = JSArray()

                // 1. Daily Steps (deduplicated daily aggregates)
                if (granted.contains(HealthPermission.getReadPermission(StepsRecord::class))) {
                    try {
                        val stepBuckets = client.aggregateGroupByPeriod(
                            AggregateGroupByPeriodRequest(
                                metrics = setOf(StepsRecord.COUNT_TOTAL),
                                timeRangeFilter = TimeRangeFilter.between(
                                    startLocalDateTime,
                                    endLocalDateTime
                                ),
                                timeRangeSlicer = Period.ofDays(1)
                            )
                        )
                        for (bucket in stepBuckets) {
                            val count = bucket.result[StepsRecord.COUNT_TOTAL] ?: 0L
                            if (count > 0L) {
                                val item = JSObject()
                                item.put("date", bucket.startTime.toLocalDate().format(ISO_DATE_FMT))
                                item.put("steps", count)
                                dailyStepsArray.put(item)
                            }
                        }
                    } catch (_: Exception) {
                        // Continue syncing other granted data types
                    }
                }

                // 1b. Daily Active Calories Burned (smartwatch daily movement + exercise burn)
                if (granted.contains(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))) {
                    try {
                        val activeBuckets = client.aggregateGroupByPeriod(
                            AggregateGroupByPeriodRequest(
                                metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                                timeRangeFilter = TimeRangeFilter.between(
                                    startLocalDateTime,
                                    endLocalDateTime
                                ),
                                timeRangeSlicer = Period.ofDays(1)
                            )
                        )
                        for (bucket in activeBuckets) {
                            val kcal = bucket.result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]
                                ?.inKilocalories
                                ?.roundToInt()
                                ?: 0
                            if (kcal > 0) {
                                val item = JSObject()
                                item.put("date", bucket.startTime.toLocalDate().format(ISO_DATE_FMT))
                                item.put("activeCaloriesKcal", kcal)
                                dailyActiveCaloriesArray.put(item)
                            }
                        }
                    } catch (_: Exception) {
                        // Continue syncing other granted data types
                    }
                }

                // 1c. Daily Total Calories Burned (optional watch TDEE burn)
                if (granted.contains(HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class))) {
                    try {
                        val totalBuckets = client.aggregateGroupByPeriod(
                            AggregateGroupByPeriodRequest(
                                metrics = setOf(TotalCaloriesBurnedRecord.ENERGY_TOTAL),
                                timeRangeFilter = TimeRangeFilter.between(
                                    startLocalDateTime,
                                    endLocalDateTime
                                ),
                                timeRangeSlicer = Period.ofDays(1)
                            )
                        )
                        for (bucket in totalBuckets) {
                            val kcal = bucket.result[TotalCaloriesBurnedRecord.ENERGY_TOTAL]
                                ?.inKilocalories
                                ?.roundToInt()
                                ?: 0
                            if (kcal > 0) {
                                val item = JSObject()
                                item.put("date", bucket.startTime.toLocalDate().format(ISO_DATE_FMT))
                                item.put("totalCaloriesBurnedKcal", kcal)
                                dailyTotalCaloriesArray.put(item)
                            }
                        }
                    } catch (_: Exception) {
                        // Continue syncing other granted data types
                    }
                }

                // 2. Sleep Sessions (summed per wake-up local date)
                if (granted.contains(HealthPermission.getReadPermission(SleepSessionRecord::class))) {
                    try {
                        val sleepRes = client.readRecords(
                            ReadRecordsRequest(
                                SleepSessionRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        val sleepMinutesByDate = mutableMapOf<String, Long>()
                        for (session in sleepRes.records) {
                            val mins = Duration.between(session.startTime, session.endTime).toMinutes()
                            if (mins in 15..1200) {
                                val wakeDate = session.endTime.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                                sleepMinutesByDate[wakeDate] = (sleepMinutesByDate[wakeDate] ?: 0L) + mins
                            }
                        }
                        for ((date, totalMins) in sleepMinutesByDate) {
                            val hours = ((totalMins / 60.0) * 10.0).roundToInt() / 10.0
                            if (hours > 0.0 && hours <= 24.0) {
                                val item = JSObject()
                                item.put("date", date)
                                item.put("sleepHours", hours)
                                sleepArray.put(item)
                            }
                        }
                    } catch (_: Exception) {
                        // Continue syncing other granted data types
                    }
                }

                // 3. Exercise Sessions + Active/Total Calories Burned
                if (granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))) {
                    val canReadActiveCalories = granted.contains(
                        HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)
                    )
                    val canReadTotalCalories = granted.contains(
                        HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class)
                    )
                    try {
                        val exerciseRes = client.readRecords(
                            ReadRecordsRequest(
                                ExerciseSessionRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (session in exerciseRes.records) {
                            val durationMin = Duration.between(session.startTime, session.endTime)
                                .toMinutes()
                                .coerceAtLeast(1L)
                            val dateStr = session.startTime.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val label = session.title?.takeIf { it.isNotBlank() }
                                ?: mapExerciseTypeToLabel(session.exerciseType)
                            val mode = mapExerciseTypeToMode(session.exerciseType, label)

                            var activeKcal = 0
                            if (canReadActiveCalories) {
                                try {
                                    val agg = client.aggregate(
                                        AggregateRequest(
                                            metrics = setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL),
                                            timeRangeFilter = TimeRangeFilter.between(
                                                session.startTime,
                                                session.endTime
                                            )
                                        )
                                    )
                                    activeKcal = agg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]
                                        ?.inKilocalories
                                        ?.roundToInt()
                                        ?: 0
                                } catch (_: Exception) {
                                    activeKcal = 0
                                }
                            }
                            if (activeKcal == 0 && canReadTotalCalories) {
                                try {
                                    val agg = client.aggregate(
                                        AggregateRequest(
                                            metrics = setOf(TotalCaloriesBurnedRecord.ENERGY_TOTAL),
                                            timeRangeFilter = TimeRangeFilter.between(
                                                session.startTime,
                                                session.endTime
                                            )
                                        )
                                    )
                                    activeKcal = agg[TotalCaloriesBurnedRecord.ENERGY_TOTAL]
                                        ?.inKilocalories
                                        ?.roundToInt()
                                        ?: 0
                                } catch (_: Exception) {
                                    activeKcal = 0
                                }
                            }

                            val item = JSObject()
                            item.put("date", dateStr)
                            item.put("mode", mode)
                            item.put("activityLabel", label)
                            item.put("durationMin", durationMin)
                            item.put("estimatedCaloriesBurned", activeKcal)
                            item.put("externalId", session.metadata.id)
                            item.put("notes", "Synced from Android Health Connect")
                            cardioArray.put(item)
                        }
                    } catch (_: Exception) {
                        // Continue syncing other granted data types
                    }
                }

                // 4. Weight + Xiaomi Scale Body Composition
                data class BodyBucket(
                    var weightKg: Double? = null,
                    var bodyFatPct: Double? = null,
                    var leanBodyMassKg: Double? = null,
                    var boneMassKg: Double? = null,
                    var waterMassKg: Double? = null,
                    var bmrKcal: Int? = null
                )

                val bodyByDate = linkedMapOf<String, BodyBucket>()

                if (granted.contains(HealthPermission.getReadPermission(WeightRecord::class))) {
                    try {
                        val res = client.readRecords(
                            ReadRecordsRequest(
                                WeightRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (rec in res.records.sortedBy { it.time }) {
                            val d = rec.time.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val kg = (rec.weight.inKilograms * 100.0).roundToLong() / 100.0
                            if (kg in 20.0..300.0) {
                                bodyByDate.getOrPut(d) { BodyBucket() }.weightKg = kg
                            }
                        }
                    } catch (_: Exception) {}
                }

                if (granted.contains(HealthPermission.getReadPermission(BodyFatRecord::class))) {
                    try {
                        val res = client.readRecords(
                            ReadRecordsRequest(
                                BodyFatRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (rec in res.records.sortedBy { it.time }) {
                            val d = rec.time.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val pct = (rec.percentage.value * 10.0).roundToInt() / 10.0
                            if (pct in 2.0..80.0) {
                                bodyByDate.getOrPut(d) { BodyBucket() }.bodyFatPct = pct
                            }
                        }
                    } catch (_: Exception) {}
                }

                if (granted.contains(HealthPermission.getReadPermission(LeanBodyMassRecord::class))) {
                    try {
                        val res = client.readRecords(
                            ReadRecordsRequest(
                                LeanBodyMassRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (rec in res.records.sortedBy { it.time }) {
                            val d = rec.time.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val kg = (rec.mass.inKilograms * 10.0).roundToInt() / 10.0
                            if (kg in 15.0..150.0) {
                                bodyByDate.getOrPut(d) { BodyBucket() }.leanBodyMassKg = kg
                            }
                        }
                    } catch (_: Exception) {}
                }

                if (granted.contains(HealthPermission.getReadPermission(BoneMassRecord::class))) {
                    try {
                        val res = client.readRecords(
                            ReadRecordsRequest(
                                BoneMassRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (rec in res.records.sortedBy { it.time }) {
                            val d = rec.time.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val kg = (rec.mass.inKilograms * 10.0).roundToInt() / 10.0
                            if (kg in 0.5..10.0) {
                                bodyByDate.getOrPut(d) { BodyBucket() }.boneMassKg = kg
                            }
                        }
                    } catch (_: Exception) {}
                }

                if (granted.contains(HealthPermission.getReadPermission(BodyWaterMassRecord::class))) {
                    try {
                        val res = client.readRecords(
                            ReadRecordsRequest(
                                BodyWaterMassRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (rec in res.records.sortedBy { it.time }) {
                            val d = rec.time.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val kg = rec.mass.inKilograms
                            if (kg in 10.0..120.0) {
                                bodyByDate.getOrPut(d) { BodyBucket() }.waterMassKg = kg
                            }
                        }
                    } catch (_: Exception) {}
                }

                if (granted.contains(HealthPermission.getReadPermission(BasalMetabolicRateRecord::class))) {
                    try {
                        val res = client.readRecords(
                            ReadRecordsRequest(
                                BasalMetabolicRateRecord::class,
                                timeRangeFilter = TimeRangeFilter.between(startInstant, endInstant)
                            )
                        )
                        for (rec in res.records.sortedBy { it.time }) {
                            val d = rec.time.atZone(zone).toLocalDate().format(ISO_DATE_FMT)
                            val kcal = rec.basalMetabolicRate.inKilocaloriesPerDay.roundToInt()
                            if (kcal in 500..6000) {
                                bodyByDate.getOrPut(d) { BodyBucket() }.bmrKcal = kcal
                            }
                        }
                    } catch (_: Exception) {}
                }

                for ((date, bucket) in bodyByDate) {
                    val weightKg = bucket.weightKg ?: continue
                    val comp = JSObject()
                    bucket.bodyFatPct?.let { comp.put("bodyFatPct", it) }
                    bucket.leanBodyMassKg?.let { comp.put("leanBodyMassKg", it) }
                    bucket.boneMassKg?.let { comp.put("boneMassKg", it) }
                    bucket.bmrKcal?.let { comp.put("bmrKcal", it) }
                    if (bucket.waterMassKg != null) {
                        val waterPct = ((bucket.waterMassKg!! / weightKg) * 1000.0).roundToInt() / 10.0
                        if (waterPct in 20.0..85.0) {
                            comp.put("waterPct", waterPct)
                        }
                    }
                    if (bucket.leanBodyMassKg != null && bucket.boneMassKg != null) {
                        val muscleKg = ((bucket.leanBodyMassKg!! - bucket.boneMassKg!!) * 10.0).roundToInt() / 10.0
                        if (muscleKg in 10.0..120.0) {
                            comp.put("muscleMassKg", muscleKg)
                        }
                    }

                    val item = JSObject()
                    item.put("date", date)
                    item.put("weightKg", weightKg)
                    item.put("isFasted", true)
                    item.put("source", "mi_fitness_webhook")
                    item.put("notes", "Synced from Android Health Connect")
                    if (comp.length() > 0) {
                        item.put("bodyComp", comp)
                    }
                    weighInsArray.put(item)
                }

                val ret = JSObject()
                ret.put("dailySteps", dailyStepsArray)
                ret.put("dailyActiveCalories", dailyActiveCaloriesArray)
                ret.put("dailyTotalCalories", dailyTotalCaloriesArray)
                ret.put("sleep", sleepArray)
                ret.put("cardio", cardioArray)
                ret.put("weighIns", weighInsArray)
                ret.put("syncedAt", Instant.now().toString())
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject("Failed to sync Health Connect data: ${e.message}", e)
            }
        }
    }

    private fun mapExerciseTypeToLabel(type: Int): String {
        return when (type) {
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "Outdoor Run"
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "Treadmill Run"
            ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "Walking"
            ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "Hiking"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "Cycling"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "Indoor Cycling"
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL,
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "Swimming"
            ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON -> "Badminton"
            ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL -> "Basketball"
            ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "Elliptical"
            ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "HIIT"
            ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
            ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "Strength Training"
            ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "Rowing Machine"
            ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING,
            ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE -> "Stair Climbing"
            ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "Yoga"
            ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "Tennis"
            ExerciseSessionRecord.EXERCISE_TYPE_VOLLEYBALL -> "Volleyball"
            else -> "Health Connect Workout"
        }
    }

    private fun mapExerciseTypeToMode(type: Int, label: String): String {
        val lower = label.lowercase()
        return when {
            type == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL ||
                type == ExerciseSessionRecord.EXERCISE_TYPE_HIKING ||
                type == ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING ||
                type == ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE ||
                lower.contains("treadmill") ||
                lower.contains("incline") -> "incline_walk"
            type == ExerciseSessionRecord.EXERCISE_TYPE_RUNNING ||
                lower.contains("run") ||
                lower.contains("jog") -> "interval_run"
            type == ExerciseSessionRecord.EXERCISE_TYPE_WALKING ||
                lower.contains("walk") -> "easy_walk"
            else -> "sport"
        }
    }
}
