package com.example.Uber.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class BookingRequest {
    
    @NotNull(message = "Passenger ID is required")
    private Long passengerId;
    
    private Long driverId;
    
    private String pickupLocation;

    private Double pickupLocationLatitude;
    private Double pickupLocationLongitude;
    
    @NotBlank(message = "Dropoff location is required")
    private String dropoffLocation;
    
    @NotNull(message = "Fare is required")
    @Positive(message = "Fare must be positive")
    private BigDecimal fare;
    
    private LocalDateTime scheduledPickupTime;

    @JsonIgnore
    @AssertTrue(message = "Pickup location or both pickup coordinates are required")
    public boolean isPickupLocationProvided() {
        boolean hasCoordinates = pickupLocationLatitude != null && pickupLocationLongitude != null;
        boolean hasPartialCoordinates = (pickupLocationLatitude == null) != (pickupLocationLongitude == null);
        return !hasPartialCoordinates && (hasCoordinates || (pickupLocation != null && !pickupLocation.isBlank()));
    }
}

