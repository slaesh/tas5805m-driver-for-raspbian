CFLAGS_tas58xx.o += -g

KDIR ?= /lib/modules/$(shell uname -r)/build
PWD := $(shell pwd)

# Compile Sonocotta's tas58xx.o into your target snd-soc-tas5805m.ko module name
obj-m := snd-soc-tas5805m.o
snd-soc-tas5805m-objs := tas58xx.o

# Uncomment to enable kernel debug logs if needed
# ccflags-y := -DDEBUG

all:
	make -C $(KDIR) M=$(PWD) modules

clean:
	make -C $(KDIR) M=$(PWD) clean

install:
	@echo "==> Compressing module with XZ..."
	xz -fk snd-soc-tas5805m.ko
	@echo "==> Installing module to system updates directory..."
	sudo cp snd-soc-tas5805m.ko.xz /lib/modules/$(shell uname -r)/updates/
	@echo "==> Updating kernel module dependencies..."
	sudo depmod -a
