obj-m := snd-soc-tas5805m.o
snd-soc-tas5805m-objs := tas58xx.o

KDIR ?= /lib/modules/$(shell uname -r)/build
PWD := $(shell pwd)

all:
	make -C $(KDIR) M=$(PWD) modules

clean:
	make -C $(KDIR) M=$(PWD) clean
