import paramiko
import time

hostname = "195.43.142.246"
username = "root"
password = "0DAjze8ynl"

def fix_project():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    
    print("Connecting to server...")
    try:
        client.connect(hostname, username=username, password=password, timeout=120, banner_timeout=600)
        print("Connected!")
    except Exception as e:
        print(f"Failed to connect: {e}")
        return

    # 1. Fix Nginx configuration
    nginx_config = """
server {
    server_name 195-43-142-246.sslip.io;
    client_max_body_size 20m;

    # --- gq-logistics (existing) ---
    location /miniappkanban/ {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location /miniappkanban {
        return 301 /miniappkanban/;
    }
    
    location /gq-logistics/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # --- ita_pi_delivery: itapi ---
    location /itapi/ {
        proxy_pass http://localhost:5173/itapi/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /itapi/api/ {
        proxy_pass http://localhost:8080/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /itapi/telegram/ {
        proxy_pass http://localhost:8080/telegram/;
        proxy_set_header Host $host;
    }
    
    location /itapi/uploads/ {
        proxy_pass http://localhost:8080/uploads/;
        proxy_set_header Host $host;
    }

    location /itapi/healthz { proxy_pass http://localhost:8080/healthz; proxy_set_header Host $host; }
    location /itapi/readyz  { proxy_pass http://localhost:8080/readyz; proxy_set_header Host $host; }

    listen 443 ssl;
    ssl_certificate /etc/letsencrypt/live/195-43-142-246.sslip.io/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/195-43-142-246.sslip.io/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
}

server {
    listen 80;
    server_name 195-43-142-246.sslip.io;
    return 301 https://$host$request_uri;
}
"""
    print("Writing new Nginx config...")
    # Use heredoc to write the file safely
    cmd = f"cat << 'EOF' > /etc/nginx/sites-available/gq-logistics\n{nginx_config}\nEOF"
    client.exec_command(cmd)
    
    print("Testing and reloading Nginx...")
    stdin, stdout, stderr = client.exec_command("nginx -t && systemctl restart nginx")
    print(stdout.read().decode())
    print(stderr.read().decode())

    # 2. Check and start processes
    print("Checking for listening ports...")
    stdin, stdout, stderr = client.exec_command("netstat -tulnp")
    netstat_output = stdout.read().decode()
    print(netstat_output)

    # Start our project if not listening on 3001
    if ":3001" not in netstat_output:
        print("Starting tg-task backend...")
        client.exec_command("cd /root/tg-task/backend && pm2 start dist/index.js --name tg-task && pm2 save")
    else:
        print("tg-task backend is already listening on 3001")

    # Check for other projects
    # Port 8000: gq-logistics
    # Port 8080: itapi
    # Port 5173: itapi frontend (dev mode?)
    
    print("PM2 status:")
    stdin, stdout, stderr = client.exec_command("pm2 status")
    print(stdout.read().decode())

    client.close()
    print("Done!")

if __name__ == "__main__":
    fix_project()
