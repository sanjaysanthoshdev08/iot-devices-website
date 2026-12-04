package com.hykon.iot_backend.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hykon.iot_backend.entity.Role;
import com.hykon.iot_backend.entity.RoleName;
import com.hykon.iot_backend.entity.User;
import com.hykon.iot_backend.exception.InvalidCredentialsException;
import com.hykon.iot_backend.repository.RoleRepository;
import com.hykon.iot_backend.repository.UserRepository;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class GoogleLoginServiceTest {

    private static final String CLIENT_ID = "test-client.apps.googleusercontent.com";

    @Mock private GoogleTokenVerifier verifier;
    @Mock private UserRepository userRepository;
    @Mock private RoleRepository roleRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private LoginService loginService;

    @InjectMocks private GoogleLoginService service;

    private User existing(RoleName role, String status) {
        User user = new User();
        user.setEmail("customer@example.com");
        user.setStatus(status);
        user.setRole(new Role(role));
        return user;
    }

    private void verified() {
        when(verifier.verify("tok"))
                .thenReturn(new GoogleIdentity("customer@example.com", "Customer One", true));
    }

    @Test
    void existingCustomerSignsIntoTheirOwnAccount() {
        verified();
        User user = existing(RoleName.USER, "ACTIVE");
        when(userRepository.findByEmail("customer@example.com")).thenReturn(Optional.of(user));
        LoginService.LoginResult result = new LoginService.LoginResult(user, "a", "r");
        when(loginService.issueTokens(user)).thenReturn(result);

        assertSame(result, service.login("tok"));
        verify(userRepository, never()).save(any());
    }

    @Test
    void newVerifiedEmailCreatesACustomerAccount() {
        verified();
        when(userRepository.findByEmail("customer@example.com")).thenReturn(Optional.empty());
        when(roleRepository.findByName(RoleName.USER)).thenReturn(Optional.of(new Role(RoleName.USER)));
        when(passwordEncoder.encode(any())).thenReturn("hash");
        when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));
        when(loginService.issueTokens(any(User.class)))
                .thenAnswer(i -> new LoginService.LoginResult(i.getArgument(0), "a", "r"));

        service.login("tok");

        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(saved.capture());
        assertEquals("customer@example.com", saved.getValue().getEmail());
        assertEquals("Customer One", saved.getValue().getName());
        assertEquals(RoleName.USER, saved.getValue().getRole().getName());
        assertEquals("ACTIVE", saved.getValue().getStatus());
        assertEquals("hash", saved.getValue().getPassword());
    }

    @Test
    void administratorsCannotUseGoogleSignIn() {
        verified();
        when(userRepository.findByEmail("customer@example.com"))
                .thenReturn(Optional.of(existing(RoleName.HYKON_ADMIN, "ACTIVE")));

        assertThrows(InvalidCredentialsException.class, () -> service.login("tok"));
        verify(loginService, never()).issueTokens(any());
    }

    @Test
    void inactiveAccountsAreRefused() {
        verified();
        when(userRepository.findByEmail("customer@example.com"))
                .thenReturn(Optional.of(existing(RoleName.USER, "INACTIVE")));

        assertThrows(InvalidCredentialsException.class, () -> service.login("tok"));
        verify(loginService, never()).issueTokens(any());
    }

    @Test
    void badGoogleTokenIsRefused() {
        when(verifier.verify("tok")).thenThrow(new InvalidCredentialsException("Google sign-in failed"));

        assertThrows(InvalidCredentialsException.class, () -> service.login("tok"));
        verifyNoInteractions(userRepository, loginService);
    }

    // ---- token checks (what Google says about the token) ----

    private GoogleTokenVerifier realVerifier() {
        return new GoogleTokenVerifier(CLIENT_ID);
    }

    private com.fasterxml.jackson.databind.JsonNode json(String aud, String iss, String verified) throws Exception {
        return new ObjectMapper().readTree("{\"aud\":\"" + aud + "\",\"iss\":\"" + iss
                + "\",\"email\":\"Person@Example.com\",\"email_verified\":\"" + verified
                + "\",\"name\":\"Person\"}");
    }

    @Test
    void acceptsATokenIssuedForThisWebsite() throws Exception {
        GoogleIdentity id = realVerifier().check(json(CLIENT_ID, "https://accounts.google.com", "true"));
        assertEquals("person@example.com", id.email());
        assertEquals("Person", id.name());
    }

    @Test
    void rejectsATokenIssuedForAnotherWebsite() throws Exception {
        assertThrows(InvalidCredentialsException.class,
                () -> realVerifier().check(json("someone-else.apps.googleusercontent.com", "https://accounts.google.com", "true")));
    }

    @Test
    void rejectsAWrongIssuerOrUnverifiedEmail() throws Exception {
        assertThrows(InvalidCredentialsException.class,
                () -> realVerifier().check(json(CLIENT_ID, "https://evil.example.com", "true")));
        assertThrows(InvalidCredentialsException.class,
                () -> realVerifier().check(json(CLIENT_ID, "https://accounts.google.com", "false")));
    }

    @Test
    void refusesWhenGoogleSignInIsNotConfigured() {
        assertThrows(InvalidCredentialsException.class, () -> new GoogleTokenVerifier("").verify("tok"));
    }
}
