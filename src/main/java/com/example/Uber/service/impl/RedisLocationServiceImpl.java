package com.example.Uber.service.impl;

import com.example.Uber.dto.DriverLocationDTO;
import com.example.Uber.entity.DriverPosition;
import com.example.Uber.repository.DriverPositionRepository;
import com.example.Uber.service.LocationService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.geo.Circle;
import org.springframework.data.geo.Distance;
import org.springframework.data.geo.GeoResult;
import org.springframework.data.geo.GeoResults;
import org.springframework.data.geo.Metrics;
import org.springframework.data.geo.Point;
import org.springframework.data.redis.connection.RedisGeoCommands;
import org.springframework.data.redis.connection.RedisGeoCommands.GeoLocation;
import org.springframework.data.redis.core.GeoOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

@Service
@RequiredArgsConstructor
public class RedisLocationServiceImpl implements LocationService {

    private static final String DRIVER_GEO_OPS_KEY = "driver:geo"; // represent location of driver entity in redis
    private static final long CHECKPOINT_INTERVAL = TimeUnit.SECONDS.toNanos(30);
    private final DriverPositionRepository positionRepository;
    private final Map<String, Long> lastCheckpoint = new ConcurrentHashMap<>();
    private volatile boolean initialSyncComplete;

    private void restorePositionsIfNeeded() {
        if (initialSyncComplete && Boolean.TRUE.equals(stringRedisTemplate.hasKey(DRIVER_GEO_OPS_KEY))) return;
        synchronizePositions();
    }

    private synchronized void synchronizePositions() {
        boolean redisHasPositions = Boolean.TRUE.equals(stringRedisTemplate.hasKey(DRIVER_GEO_OPS_KEY));
        if (initialSyncComplete && redisHasPositions) return;

        GeoOperations<String, String> geo = stringRedisTemplate.opsForGeo();
        if (redisHasPositions) {
            Set<String> members = stringRedisTemplate.opsForZSet().range(DRIVER_GEO_OPS_KEY, 0, -1);
            if (members != null && !members.isEmpty()) {
                List<String> ids = new ArrayList<>(members);
                Set<String> savedIds = new HashSet<>();
                positionRepository.findAllById(ids).forEach(position -> savedIds.add(position.getDriverId()));
                List<Point> points = geo.position(DRIVER_GEO_OPS_KEY, ids.toArray(new String[0]));
                List<DriverPosition> missing = new ArrayList<>();
                for (int i = 0; points != null && i < points.size(); i++) {
                    Point point = points.get(i);
                    if (point != null && !savedIds.contains(ids.get(i))) {
                        missing.add(new DriverPosition(ids.get(i), point.getY(), point.getX()));
                    }
                }
                if (!missing.isEmpty()) positionRepository.saveAll(missing);
            }
        } else {
            Map<String, Point> positions = new HashMap<>();
            positionRepository.findAll().forEach(position -> positions.put(position.getDriverId(),
                    new Point(position.getLongitude(), position.getLatitude())));
            if (!positions.isEmpty()) geo.add(DRIVER_GEO_OPS_KEY, positions);
        }
        initialSyncComplete = true;
    }

    private final StringRedisTemplate stringRedisTemplate;

    @Override
    public Boolean saveDriverLocation(String driverId, Double latitude, Double longitude) {
        if (driverId == null || driverId.trim().isEmpty()) {
            throw new IllegalArgumentException("Driver ID cannot be null or empty");
        }
        if (latitude == null || latitude < -90.0 || latitude > 90.0) {
            throw new IllegalArgumentException("Latitude must be between -90 and 90");
        }
        if (longitude == null || longitude < -180.0 || longitude > 180.0) {
            throw new IllegalArgumentException("Longitude must be between -180 and 180");
        }

        restorePositionsIfNeeded();
        long now = System.nanoTime();
        lastCheckpoint.compute(driverId, (id, previous) -> {
            if (previous == null || now - previous >= CHECKPOINT_INTERVAL) {
                positionRepository.save(new DriverPosition(id, latitude, longitude));
                return now;
            }
            return previous;
        });
        GeoOperations<String, String> geoOperations = stringRedisTemplate.opsForGeo();

        // Spring Data Redis Point(x, y) expects x = longitude, y = latitude
        geoOperations.add(DRIVER_GEO_OPS_KEY,
                new RedisGeoCommands.GeoLocation<>(driverId, new Point(longitude, latitude))
        );

        return true;
    }

    @Override
    public List<DriverLocationDTO> getNearbyDrivers(Double latitude, Double longitude, Double radius) {
        if (latitude == null || latitude < -90.0 || latitude > 90.0) {
            throw new IllegalArgumentException("Latitude must be between -90 and 90");
        }
        if (longitude == null || longitude < -180.0 || longitude > 180.0) {
            throw new IllegalArgumentException("Longitude must be between -180 and 180");
        }
        if (radius == null || radius <= 0) {
            throw new IllegalArgumentException("Radius must be greater than 0");
        }

        restorePositionsIfNeeded();
        GeoOperations<String, String> geoOperations = stringRedisTemplate.opsForGeo();

        Distance circleRadius = new Distance(radius, Metrics.KILOMETERS);
        // Spring Data Redis Point(x, y) expects x = longitude, y = latitude
        Circle circle = new Circle(new Point(longitude, latitude), circleRadius);

        RedisGeoCommands.GeoRadiusCommandArgs args = RedisGeoCommands.GeoRadiusCommandArgs
                .newGeoRadiusArgs()
                .includeCoordinates();

        GeoResults<GeoLocation<String>> results = geoOperations.radius(DRIVER_GEO_OPS_KEY, circle, args);

        if (results == null) {
            return Collections.emptyList();
        }

        List<DriverLocationDTO> driverLocations = new ArrayList<>();

        for (GeoResult<GeoLocation<String>> result : results) {
            if (result == null || result.getContent() == null) {
                continue;
            }

            String driverId = result.getContent().getName();
            Point point = result.getContent().getPoint();

            // Fallback to position lookup if coordinate was not populated
            if (point == null) {
                List<Point> positions = geoOperations.position(DRIVER_GEO_OPS_KEY, driverId);
                if (positions != null && !positions.isEmpty()) {
                    point = positions.get(0);
                }
            }

            if (point != null) {
                DriverLocationDTO driverLocation = DriverLocationDTO.builder()
                        .driverId(driverId)
                        .latitude(point.getY())
                        .longitude(point.getX())
                        .build();

                driverLocations.add(driverLocation);
            }
        }

        return driverLocations;
    }
}
