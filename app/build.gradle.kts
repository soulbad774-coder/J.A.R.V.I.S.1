plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.jarvis.os"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.jarvis.os"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        // Loads the hosted J.A.R.V.I.S. web interface without embedding any API keys or secrets in the APK
        buildConfigField(
            "String",
            "JARVIS_WEB_URL",
            "\"https://ais-pre-kfnxfi4q73g54beuuducle-418970665537.asia-southeast1.run.app\""
        )
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
