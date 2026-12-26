import { useEffect, useState } from 'react';

const zone = 'Africa/Accra'; // the shop's time, whatever a device is set to

export function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time className="clock" dateTime={now.toISOString()}>
      <strong>{now.toLocaleTimeString('en-GB', { timeZone: zone })}</strong>
      <span>
        {now.toLocaleDateString('en-GB', {
          timeZone: zone,
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}
      </span>
    </time>
  );
}
