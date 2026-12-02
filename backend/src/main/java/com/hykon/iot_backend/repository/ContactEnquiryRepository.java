package com.hykon.iot_backend.repository;

import com.hykon.iot_backend.entity.ContactEnquiry;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ContactEnquiryRepository extends JpaRepository<ContactEnquiry, Long> {

    Page<ContactEnquiry> findAllByOrderByCreatedAtDesc(Pageable pageable);
}
