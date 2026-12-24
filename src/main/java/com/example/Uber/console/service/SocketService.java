package com.example.Uber.console.service;

import org.springframework.context.annotation.Profile;


import com.example.Uber.console.dtos.DriverNotificationDTO;
import com.example.Uber.console.dtos.RideRequestDTO;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Service;

@Profile("render-free")
@Service
@RequiredArgsConstructor
@Slf4j
public class SocketService {

    private final SimpMessagingTemplate messagingTemplate;

    public void notifyDriversForNewRide(RideRequestDTO rideRequestDTO) {
        DriverNotificationDTO driverNotificationDTO = DriverNotificationDTO.builder()
                .pickUpLocationLatitude(rideRequestDTO.getPickUpLocationLatitude())
                .pickUpLocationLongitude(rideRequestDTO.getPickUpLocationLongitude())
                .bookingId(rideRequestDTO.getBookingId())
                .build();
        for (Integer driverId : rideRequestDTO.getDriverIds()) {
            messagingTemplate.convertAndSend("/topic/new-ride/" + driverId, driverNotificationDTO);
        }
    }
}