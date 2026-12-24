package com.example.Uber.controller;

import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ConsoleConfigController {
    @Value("${console.socket-url:}")
    private String socketUrl;

    @GetMapping("/api/console-config")
    public Map<String, String> config() {
        return Map.of("socketUrl", socketUrl);
    }
}
