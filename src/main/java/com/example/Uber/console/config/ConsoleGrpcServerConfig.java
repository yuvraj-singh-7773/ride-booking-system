package com.example.Uber.console.config;

import com.example.Uber.console.service.RideNotificationServiceImpl;
import io.grpc.Server;
import io.grpc.ServerBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

@Configuration
@Profile("render-free")
public class ConsoleGrpcServerConfig {

    @Bean(initMethod = "start", destroyMethod = "shutdown")
    public Server consoleNotificationServer(RideNotificationServiceImpl notificationService,
            @Value("${console.grpc-server-port:9091}") int port) {
        return ServerBuilder.forPort(port)
                .addService(notificationService)
                .build();
    }
}
