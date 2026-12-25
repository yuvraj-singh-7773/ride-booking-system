package com.example.Uber.repository;

import com.example.Uber.entity.DriverPosition;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DriverPositionRepository extends JpaRepository<DriverPosition, String> {
}
