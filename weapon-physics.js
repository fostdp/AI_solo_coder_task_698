const AncientSiegePhysics = (function() {
  const GRAVITY = 9.8;
  const AIR_DENSITY = 1.2;
  const DRAG_COEFFICIENT = 0.47;

  class AirResistance {
    constructor(options = {}) {
      this.dragCoefficient = options.dragCoefficient || DRAG_COEFFICIENT;
      this.airDensity = options.airDensity || AIR_DENSITY;
      this.areaScale = options.areaScale || 0.01;
    }

    calcCrossSectionalArea(mass) {
      return this.areaScale * Math.pow(mass / 100, 2/3);
    }

    calcDragAcceleration(velocity, mass) {
      const speedSq = velocity.x * velocity.x + velocity.y * velocity.y;
      const speed = Math.sqrt(speedSq);
      if (speed < 0.1) return { x: 0, y: 0 };

      const area = this.calcCrossSectionalArea(mass);
      const dragMagnitude = 0.5 * this.airDensity * this.dragCoefficient * area * speedSq / mass;
      
      return {
        x: -dragMagnitude * (velocity.x / speed),
        y: -dragMagnitude * (velocity.y / speed)
      };
    }

    getDragFactor(mass, scaleFactor = 1) {
      const area = this.calcCrossSectionalArea(mass);
      return 0.5 * this.airDensity * this.dragCoefficient * area / mass * scaleFactor;
    }
  }

  class TrebuchetLever {
    constructor(options = {}) {
      this.efficiencyBase = options.efficiencyBase || 0.45;
      this.efficiencyArmBonus = options.efficiencyArmBonus || 0.12;
      this.maxArmLength = options.maxArmLength || 8;
      this.releaseFactorBase = options.releaseFactorBase || 0.4;
      this.releaseFactorMax = options.releaseFactorMax || 0.6;
    }

    calcEfficiency(armLength) {
      return this.efficiencyBase + this.efficiencyArmBonus * Math.min(armLength / this.maxArmLength, 1);
    }

    calcReleaseFactor(releaseSpeed) {
      return this.releaseFactorBase + this.releaseFactorMax * releaseSpeed * releaseSpeed;
    }

    calcLaunchVelocity(params) {
      const { counterweight, stoneMass, armLength, releaseSpeed } = params;
      const eta = this.calcEfficiency(armLength);
      const releaseFactor = this.calcReleaseFactor(releaseSpeed);
      return Math.sqrt(2 * GRAVITY * counterweight * armLength * eta * releaseFactor / stoneMass);
    }

    calcKineticEnergy(stoneMass, velocity) {
      const m = stoneMass * 0.5;
      return 0.5 * m * velocity * velocity;
    }

    calcMomentum(stoneMass, velocity) {
      return stoneMass * 0.5 * velocity;
    }

    calcImpactForce(stoneMass, velocity, impactTime = 0.1) {
      return this.calcMomentum(stoneMass, velocity) / impactTime;
    }
  }

  class ProjectileMotion {
    constructor(options = {}) {
      this.gravity = options.gravity || GRAVITY;
      this.airResistance = new AirResistance(options.airResistance);
      this.maxTime = options.maxTime || 30;
    }

    simulate(params, launchVelocity, startPos, scaleFactor = 1) {
      const { stoneMass, windForce = 0 } = params;
      const alpha = params.launchAngle * Math.PI / 180;
      
      let position = { x: startPos.x, y: startPos.y };
      let velocity = {
        x: launchVelocity * Math.cos(alpha) * scaleFactor,
        y: -launchVelocity * Math.sin(alpha) * scaleFactor
      };
      
      const trajectory = [{ x: position.x, y: position.y }];
      const dt = 0.02;
      let t = 0;
      let maxHeight = startPos.y;
      const windAccel = windForce * 3.0 * scaleFactor;
      const dragFactor = this.airResistance.getDragFactor(stoneMass, scaleFactor);

      while (t < this.maxTime) {
        const speedSq = velocity.x * velocity.x + velocity.y * velocity.y;
        const speed = Math.sqrt(speedSq);
        if (speed > 0.1) {
          const dragAccel = dragFactor * speedSq;
          velocity.x -= dragAccel * (velocity.x / speed) * dt;
          velocity.y -= dragAccel * (velocity.y / speed) * dt;
        }

        velocity.x += windAccel * dt;
        velocity.y += this.gravity * scaleFactor * dt;
        position.x += velocity.x * dt;
        position.y += velocity.y * dt;
        t += dt;

        trajectory.push({ x: position.x, y: position.y });

        if (position.y < maxHeight) maxHeight = position.y;

        if (position.y > startPos.groundY && t > 0.1) break;
      }

      return {
        points: trajectory,
        finalPosition: position,
        maxHeight,
        flightTime: t,
        range: (position.x - startPos.x) / scaleFactor
      };
    }
  }

  class SiegeWeapon {
    constructor(type = 'trebuchet', options = {}) {
      this.type = type;
      this.lever = new TrebuchetLever(options.lever);
      this.projectile = new ProjectileMotion(options.projectile);
    }

    fire(params, startPos, scaleFactor = 1) {
      const launchVelocity = this.lever.calcLaunchVelocity(params);
      const kineticEnergy = this.lever.calcKineticEnergy(params.stoneMass, launchVelocity);
      const momentum = this.lever.calcMomentum(params.stoneMass, launchVelocity);
      const impactForce = this.lever.calcImpactForce(params.stoneMass, launchVelocity);
      
      const motion = this.projectile.simulate(params, launchVelocity, startPos, scaleFactor);
      const alpha = params.launchAngle * Math.PI / 180;

      return {
        velocity: launchVelocity,
        velocityX: launchVelocity * Math.cos(alpha),
        velocityY: launchVelocity * Math.sin(alpha),
        kineticEnergy,
        momentum,
        impactForce,
        maxHeight: (startPos.groundY - motion.maxHeight) / scaleFactor,
        rangeDistance: motion.range,
        flightTime: motion.flightTime,
        trajectory: motion.points,
        finalPosition: motion.finalPosition
      };
    }

    analyzePower(params) {
      const result = this.fire(params, { x: 0, y: 0, groundY: 0 }, 1);
      return {
        launchVelocity: result.velocity,
        kineticEnergy: result.kineticEnergy,
        momentum: result.momentum,
        impactForce: result.impactForce,
        maxHeight: result.maxHeight,
        rangeDistance: result.rangeDistance,
        flightTime: result.flightTime,
        powerLevel: this.calcPowerLevel(result.kineticEnergy)
      };
    }

    calcPowerLevel(kineticEnergy) {
      if (kineticEnergy >= 50000) return 'S';
      if (kineticEnergy >= 30000) return 'A';
      if (kineticEnergy >= 20000) return 'B';
      if (kineticEnergy >= 10000) return 'C';
      if (kineticEnergy >= 5000) return 'D';
      return 'E';
    }

    getBallisticSnapshot(params, scaleFactor = 1) {
      const result = this.fire(params, { x: 0, y: 0, groundY: 0 }, scaleFactor);
      return {
        launchVelocity: result.velocity,
        launchVx: result.velocityX,
        launchVy: result.velocityY,
        kineticEnergy: result.kineticEnergy,
        momentum: result.momentum,
        impactForce: result.impactForce,
        maxHeight: result.maxHeight,
        rangeDistance: result.rangeDistance,
        flightTime: result.flightTime
      };
    }
  }

  class WeaponFactory {
    static create(type, options = {}) {
      switch (type.toLowerCase()) {
        case 'trebuchet':
        case '回回炮':
          return new SiegeWeapon('trebuchet', options);
        case 'catapult':
        case '投石机':
          return new SiegeWeapon('catapult', {
            lever: { efficiencyBase: 0.35, efficiencyArmBonus: 0.08 },
            ...options
          });
        case 'ballista':
        case '弩炮':
          return new SiegeWeapon('ballista', {
            lever: { efficiencyBase: 0.55, efficiencyArmBonus: 0.05 },
            ...options
          });
        default:
          return new SiegeWeapon('trebuchet', options);
      }
    }
  }

  return {
    AirResistance,
    TrebuchetLever,
    ProjectileMotion,
    SiegeWeapon,
    WeaponFactory,
    GRAVITY,
    AIR_DENSITY,
    DRAG_COEFFICIENT
  };
})();

module.exports = AncientSiegePhysics;
