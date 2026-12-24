package com.example.Uber.console.service;

import org.springframework.context.annotation.Profile;

import com.example.Uber.console.dtos.RideRequestDTO;
import io.grpc.stub.StreamObserver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import com.example.Uber.RideNotificationRequest;
import com.example.Uber.RideNotificationResponse;
import com.example.Uber.RideNotificationServiceGrpc;

@Profile("render-free")
@Service
@RequiredArgsConstructor
public class RideNotificationServiceImpl extends RideNotificationServiceGrpc.RideNotificationServiceImplBase {
    private final SocketService socketService;

    @Override
    public void notifyDriversForNewRide(RideNotificationRequest request, StreamObserver<RideNotificationResponse> responseObserver) {
        RideRequestDTO rideRequestDTO = RideRequestDTO.builder()
                .pickUpLocationLatitude(request.getPickUpLocationLatitude())
                .pickUpLocationLongitude(request.getPickUpLocationLongitude())
                .bookingId(request.getBookingId())
                .driverIds(request.getDriverIdsList())
                .build();
        socketService.notifyDriversForNewRide(rideRequestDTO);
        responseObserver.onNext(RideNotificationResponse.newBuilder().setSuccess(true).build());
        responseObserver.onCompleted();
    }
}
