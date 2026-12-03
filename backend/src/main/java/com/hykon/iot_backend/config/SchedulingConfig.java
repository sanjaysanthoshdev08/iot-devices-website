package com.hykon.iot_backend.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Lets @Scheduled jobs run (the alert check). */
@Configuration
@EnableScheduling
public class SchedulingConfig {
}
