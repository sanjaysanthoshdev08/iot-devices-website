package com.hykon.iot_backend.service;

/** The verified details Google gives about the person who signed in. */
public record GoogleIdentity(String email, String name, boolean emailVerified) {
}
