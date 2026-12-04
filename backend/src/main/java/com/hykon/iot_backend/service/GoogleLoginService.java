package com.hykon.iot_backend.service;

import com.hykon.iot_backend.entity.Role;
import com.hykon.iot_backend.entity.RoleName;
import com.hykon.iot_backend.entity.User;
import com.hykon.iot_backend.exception.InvalidCredentialsException;
import com.hykon.iot_backend.repository.RoleRepository;
import com.hykon.iot_backend.repository.UserRepository;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.Base64;

/**
 * "Sign in with Google". Customers only: a verified Google email signs into the matching USER
 * account, or creates a new customer account. Company, distributor and branch administrators keep
 * password login only, so nobody is given higher rights through Google.
 */
@Service
public class GoogleLoginService {

    private final GoogleTokenVerifier verifier;
    private final UserRepository userRepository;
    private final RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;
    private final LoginService loginService;
    private final SecureRandom random = new SecureRandom();

    public GoogleLoginService(
            GoogleTokenVerifier verifier,
            UserRepository userRepository,
            RoleRepository roleRepository,
            PasswordEncoder passwordEncoder,
            LoginService loginService
    ) {
        this.verifier = verifier;
        this.userRepository = userRepository;
        this.roleRepository = roleRepository;
        this.passwordEncoder = passwordEncoder;
        this.loginService = loginService;
    }

    @Transactional
    public LoginService.LoginResult login(String idToken) {
        GoogleIdentity identity = verifier.verify(idToken);

        User user = userRepository.findByEmail(identity.email()).orElse(null);

        if (user == null) {
            user = createCustomer(identity);
        } else {
            if (!"ACTIVE".equalsIgnoreCase(user.getStatus())) {
                throw new InvalidCredentialsException("Google sign-in failed");
            }
            if (user.getRole() == null
                    || user.getRole().getName() != RoleName.USER) {
                throw new InvalidCredentialsException(
                        "Administrators must sign in with email and password"
                );
            }
        }

        return loginService.issueTokens(user);
    }

    private User createCustomer(GoogleIdentity identity) {
        Role userRole = roleRepository.findByName(RoleName.USER)
                .orElseThrow(() ->
                        new IllegalStateException("USER role is not configured"));

        String name = identity.name();
        if (name.length() < 2) {
            name = identity.email().substring(0, identity.email().indexOf('@'));
        }
        if (name.length() > 100) {
            name = name.substring(0, 100);
        }

        // A random password nobody knows: this account signs in with Google (or "forgot password").
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String unusable = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);

        User user = new User();
        user.setName(name);
        user.setEmail(identity.email());
        user.setPassword(passwordEncoder.encode(unusable));
        user.setRole(userRole);
        user.setStatus("ACTIVE");
        return userRepository.save(user);
    }
}
