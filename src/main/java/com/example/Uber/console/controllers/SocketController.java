package com.example.Uber.console.controllers;

import org.springframework.context.annotation.Profile;


import com.example.Uber.console.client.SocketGrpcClient;
import com.example.Uber.console.dtos.RideAcceptanceDTO;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.stereotype.Controller;

@Profile("render-free")
@Controller
@Slf4j
@RequiredArgsConstructor
public class SocketController {
    private final SocketGrpcClient grpcClient;
    @MessageMapping("/ride-acceptance")
    public void receiveRideAcceptance(RideAcceptanceDTO rideAcceptanceDTO) {

        try {
            boolean success = grpcClient.acceptRide(rideAcceptanceDTO.getDriverId(), rideAcceptanceDTO.getBookingId());
            if (success) {
                log.info("Ride acceptance successful: driverId={}, bookingId={}",
                        rideAcceptanceDTO.getDriverId(), rideAcceptanceDTO.getBookingId());
            } else {
                log.error("Ride acceptance failed: driverId={}, bookingId={}",
                        rideAcceptanceDTO.getDriverId(), rideAcceptanceDTO.getBookingId());
            }
        } catch (Exception e) {
            log.error("Error processing ride acceptance: driverId={}, bookingId={}",
                    rideAcceptanceDTO.getDriverId(), rideAcceptanceDTO.getBookingId(), e);
        }

    }
}
